"""Reporting & bookkeeping aggregation (spec §2D, §2A, §2G).

Date ranges are inclusive calendar dates interpreted in UTC. Financial reports
key off ``order_date`` (when the sale happened); the production and deliveries
reports key off ``needed_for_date`` (when goods are due). Cancelled orders are
excluded everywhere; the production/deliveries views also exclude fulfilled
orders (already baked / already out the door).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

_CENTS = Decimal("0.01")


def _money(value: Decimal) -> Decimal:
    return value.quantize(_CENTS, rounding=ROUND_HALF_UP)

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    EmployeePayment,
    Expense,
    FulfillmentStatus,
    FulfillmentType,
    Ingredient,
    ItemType,
    Order,
    OrderItem,
    OrderPayment,
    OrderStatus,
    PaidStatus,
    PaymentMethod,
    Product,
    Recipe,
    RecipeItem,
    StockLevel,
    TimeEntry,
    User,
)
from app.schemas.report import (
    DeliveriesOut,
    DeliveryItem,
    DeliveryRow,
    HoursReportOut,
    PaymentBreakdown,
    ProductionReportOut,
    ProductionRow,
    SalesReportOut,
    StaffHoursRow,
)
from app.schemas.expense import ExpenseOut
from app.services.time_tracking import aggregate_week, week_bounds


def _bounds(from_date: date, to_date: date) -> tuple[datetime, datetime]:
    """Half-open UTC datetime range [from 00:00, to+1 00:00)."""
    start = datetime(from_date.year, from_date.month, from_date.day, tzinfo=timezone.utc)
    end = datetime(to_date.year, to_date.month, to_date.day, tzinfo=timezone.utc) + timedelta(days=1)
    return start, end


# ---- ingredient cost (COGS) -------------------------------------------------
def product_ingredient_cost(db: Session, product_id: int, _cache: dict) -> Decimal:
    """Recipe cost of one unit of a product = Σ(qty × ingredient cost_per_unit).
    Products without a recipe contribute 0 (cost unknown). Cached per report."""
    if product_id in _cache:
        return _cache[product_id]
    recipe = db.execute(
        select(Recipe).where(Recipe.product_id == product_id).options(
            selectinload(Recipe.items).selectinload(RecipeItem.ingredient)
        )
    ).scalar_one_or_none()
    cost = Decimal(0)
    if recipe is not None:
        for ri in recipe.items:
            cost += ri.quantity * ri.ingredient.cost_per_unit
    _cache[product_id] = cost
    return cost


# ---- sales / bookkeeping ----------------------------------------------------
def sales_report(db: Session, from_date: date, to_date: date) -> SalesReportOut:
    start, end = _bounds(from_date, to_date)

    orders = db.execute(
        select(Order)
        .where(
            Order.order_date >= start,
            Order.order_date < end,
            Order.status != OrderStatus.cancelled,
        )
        .options(selectinload(Order.items))
    ).scalars().all()

    revenue = Decimal(0)
    ingredient_cost = Decimal(0)
    breakdown = {
        "cash": Decimal(0),
        "card": Decimal(0),
        "etransfer": Decimal(0),
        "unspecified": Decimal(0),
        "unpaid": Decimal(0),
    }
    cost_cache: dict = {}

    # Cash-basis, counted on the day the money arrived.
    #
    # Revenue comes from the *payments* in the window, not from the orders in
    # it, because an order can be settled in instalments on different days: a
    # $100 deposit in one week and $300 on collection the next are income in
    # two different weeks. Booking the whole total against the order date would
    # put money in a week it wasn't taken, and would double-count once part of
    # it had already been reported.
    payments = db.execute(
        select(OrderPayment)
        .join(Order, OrderPayment.order_id == Order.id)
        .where(
            OrderPayment.received_on >= from_date,
            OrderPayment.received_on <= to_date,
            Order.status != OrderStatus.cancelled,
        )
    ).scalars().all()

    for payment in payments:
        revenue += payment.amount
        if payment.method == PaymentMethod.cash:
            breakdown["cash"] += payment.amount
        elif payment.method == PaymentMethod.card:
            breakdown["card"] += payment.amount
        elif payment.method == PaymentMethod.etransfer:
            breakdown["etransfer"] += payment.amount
        else:
            breakdown["unspecified"] += payment.amount

    for order in orders:
        # COGS is matched to the revenue it produced, so it follows the same
        # rule: count an order's ingredients once it is fully settled. Matching
        # part of a recipe to a part-payment would be guesswork.
        if order.paid_status == PaidStatus.paid:
            for item in order.items:
                ingredient_cost += product_ingredient_cost(db, item.product_id, cost_cache) * item.quantity

        # Still-owed money, so the figure answers "what is outstanding?" — it
        # is not revenue and is not added to it. A part-paid order contributes
        # only its remaining balance here.
        if order.paid_status == PaidStatus.unpaid:
            breakdown["unpaid"] += order.balance_due

    expenses = db.execute(
        select(Expense)
        .where(Expense.spent_on >= from_date, Expense.spent_on <= to_date)
        .order_by(Expense.spent_on, Expense.id)
    ).scalars().all()
    expenses_total = sum((e.amount for e in expenses), Decimal(0))

    labor_cost = _labor_cost(db, start, end)
    profit = revenue - ingredient_cost - expenses_total - labor_cost

    return SalesReportOut(
        from_date=from_date,
        to_date=to_date,
        revenue=_money(revenue),
        order_count=len(orders),
        ingredient_cost=_money(ingredient_cost),
        expenses_total=_money(expenses_total),
        labor_cost=_money(labor_cost),
        profit=_money(profit),
        payment_breakdown=PaymentBreakdown(**{k: _money(v) for k, v in breakdown.items()}),
        expenses=[ExpenseOut.model_validate(e) for e in expenses],
    )


# ---- payroll cost (cash-basis: only shifts actually paid out count, matching
# revenue above — an unpaid shift is a liability, not yet an incurred cost) ----
def _labor_cost(db: Session, start: datetime, end: datetime) -> Decimal:
    rows = db.execute(
        select(TimeEntry.user_id, TimeEntry.clock_in, TimeEntry.clock_out, User.hourly_rate)
        .join(User, User.id == TimeEntry.user_id)
        .where(
            TimeEntry.clock_in >= start,
            TimeEntry.clock_in < end,
            TimeEntry.clock_out.is_not(None),
            TimeEntry.paid.is_(True),
        )
    ).all()
    total = Decimal(0)
    for _user_id, clock_in, clock_out, hourly_rate in rows:
        hours = Decimal((clock_out - clock_in).total_seconds()) / Decimal(3600)
        total += hours * hourly_rate
    # Money paid to employees in Bookkeeping, on the day it was paid. These
    # don't flag shifts paid, so nothing above is counted twice.
    total += db.scalar(
        select(func.coalesce(func.sum(EmployeePayment.amount), 0)).where(
            EmployeePayment.paid_on >= start.date(), EmployeePayment.paid_on < end.date()
        )
    ) or Decimal(0)
    return total


# ---- production summary / bake list -----------------------------------------
def production_report(
    db: Session,
    from_date: date,
    to_date: date,
    fulfillment: FulfillmentType | None = None,
) -> ProductionReportOut:
    start, end = _bounds(from_date, to_date)

    filters = [
        Order.needed_for_date >= start,
        Order.needed_for_date < end,
        Order.status != OrderStatus.cancelled,
        Order.fulfillment_status != FulfillmentStatus.fulfilled,
    ]
    if fulfillment is not None:
        filters.append(Order.fulfillment_type == fulfillment)

    # Σ quantity + count of distinct contributing orders, per product.
    rows = db.execute(
        select(
            OrderItem.product_id,
            OrderItem.product_name,
            func.sum(OrderItem.quantity),
            func.count(func.distinct(OrderItem.order_id)),
        )
        .join(Order, Order.id == OrderItem.order_id)
        .where(*filters)
        .group_by(OrderItem.product_id, OrderItem.product_name)
        .order_by(OrderItem.product_name)
    ).all()

    out_rows: list[ProductionRow] = []
    total_needed = 0
    total_to_bake = Decimal(0)
    for product_id, name, qty, order_count in rows:
        needed = int(qty or 0)
        in_stock = db.scalar(
            select(StockLevel.quantity).where(
                StockLevel.item_type == ItemType.product,
                StockLevel.item_id == product_id,
            )
        ) or Decimal(0)
        # NOT `needed - in_stock`: every order already deducted the product's
        # finished-goods stock the moment it was created (deduct_for_order runs
        # unconditionally, spec §2B/§2C), so `in_stock` going negative already
        # *is* the unmet demand from these same orders. Subtracting `needed` as
        # well double-counts it — 5 on hand with 7 ordered leaves in_stock at
        # -2, and the shortfall is 2, not (7 - -2) = 9.
        to_bake = -in_stock
        if to_bake < 0:
            to_bake = Decimal(0)
        total_needed += needed
        total_to_bake += to_bake
        out_rows.append(
            ProductionRow(
                product_id=product_id,
                product_name=name,
                total_quantity=needed,
                order_count=int(order_count),
                in_stock=in_stock,
                to_bake=to_bake,
            )
        )

    return ProductionReportOut(
        from_date=from_date,
        to_date=to_date,
        rows=out_rows,
        total_needed=total_needed,
        total_to_bake=total_to_bake,
    )


# ---- deliveries manifest ----------------------------------------------------
def deliveries_manifest(db: Session, from_date: date, to_date: date) -> DeliveriesOut:
    start, end = _bounds(from_date, to_date)

    orders = db.execute(
        select(Order)
        .where(
            Order.fulfillment_type == FulfillmentType.delivery,
            Order.needed_for_date >= start,
            Order.needed_for_date < end,
            Order.status != OrderStatus.cancelled,
        )
        .options(selectinload(Order.items))
        .order_by(Order.needed_for_date)
    ).scalars().all()

    rows = [
        DeliveryRow(
            order_id=o.id,
            needed_for_date=o.needed_for_date,
            client_name=o.client_name,
            client_phone=o.client_phone,
            delivery_address=o.delivery_address,
            delivery_name=o.delivery_name,
            items=[DeliveryItem(product_name=i.product_name, quantity=i.quantity) for i in o.items],
            box_count=len(o.items),  # distinct line items, not summed qty (§2A)
            total=o.total,
            paid_status=o.paid_status.value,
        )
        for o in orders
    ]
    return DeliveriesOut(from_date=from_date, to_date=to_date, rows=rows)


# ---- all-staff weekly hours -------------------------------------------------
def all_staff_hours(db: Session, any_day: date) -> HoursReportOut:
    monday, sunday = week_bounds(any_day)
    week_start = datetime(monday.year, monday.month, monday.day, tzinfo=timezone.utc)
    week_end = week_start + timedelta(days=7)

    users = db.execute(
        select(User).where(User.active.is_(True)).order_by(User.name)
    ).scalars().all()

    rows: list[StaffHoursRow] = []
    grand = 0.0
    for user in users:
        entries = db.execute(
            select(TimeEntry).where(
                TimeEntry.user_id == user.id,
                TimeEntry.clock_in >= week_start,
                TimeEntry.clock_in < week_end,
            )
        ).scalars().all()
        _, total = aggregate_week([(e.clock_in, e.clock_out) for e in entries], any_day)
        if total > 0:
            grand += total
        rows.append(StaffHoursRow(user_id=user.id, name=user.name, total_hours=total))

    return HoursReportOut(
        week_start=monday,
        week_end=sunday,
        rows=rows,
        grand_total_hours=round(grand, 2),
    )
