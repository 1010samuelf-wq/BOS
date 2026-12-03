"""Employees in Bookkeeping: what each one has earned, what they've been paid,
and what's still owed.

Two separate boxes, on purpose. Hours (clocked in on the tablet, or typed in
here as "a day and how many hours") earn hours x the employee's hourly rate.
Payments are whatever was actually handed over, any amount, any day — they
rarely match a week's hours to the cent. The balance is earned minus paid,
derived every time like a vendor's, so there is nothing to keep in step.

Shifts marked paid the older way (Settings -> Employees & hours, "Mark paid")
are settled already: they don't add to what's earned here, and Reports keeps
counting them as before. A payment here never marks shifts paid, so the two
are never counted twice.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import bad_request, not_found
from app.models import EmployeePayment, User
from app.models.misc import TimeEntry
from app.services import trash
from app.services.time_tracking import delete_entry as delete_shift

CENT = Decimal("0.01")
# A typed-in day of hours starts at 13:00 UTC (8 in the morning in Montreal),
# so it shows on the right day in the time views and up to 11 hours stay on it.
TYPED_START = time(13, 0, tzinfo=timezone.utc)


def _money(v: Decimal) -> Decimal:
    return Decimal(v).quantize(CENT, rounding=ROUND_HALF_UP)


def _hours(e: TimeEntry) -> Decimal:
    return Decimal((e.clock_out - e.clock_in).total_seconds()) / Decimal(3600)


def _employee(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found(f"Employee {user_id} not found")
    return user


def account(db: Session, user: User, detail: bool = False) -> dict:
    shifts = list(db.execute(
        select(TimeEntry).where(TimeEntry.user_id == user.id).order_by(TimeEntry.clock_in.desc())
    ).scalars())
    payments = list(db.execute(
        select(EmployeePayment).where(EmployeePayment.user_id == user.id)
        .order_by(EmployeePayment.paid_on.desc(), EmployeePayment.id.desc())
    ).scalars())
    owed_shifts = [s for s in shifts if s.clock_out is not None and not s.paid]
    hours = sum((_hours(s) for s in owed_shifts), Decimal(0))
    earned = sum((_hours(s) * user.hourly_rate for s in owed_shifts), Decimal(0))
    paid = sum((p.amount for p in payments), Decimal(0))
    out = {
        "id": user.id,
        "name": user.name,
        "hourly_rate": user.hourly_rate,
        "hours": hours.quantize(CENT),
        "earned": _money(earned),
        "paid": _money(paid),
        "balance": _money(earned) - _money(paid),
        "clocked_in": any(s.clock_out is None for s in shifts),
    }
    if detail:
        out["shifts"] = [
            {
                "id": s.id,
                "day": s.clock_in.date(),
                "hours": _hours(s).quantize(CENT) if s.clock_out else None,
                "paid": s.paid,
                "earned": _money(_hours(s) * user.hourly_rate) if s.clock_out else None,
            }
            for s in shifts[:30]
        ]
        out["payments"] = [
            {"id": p.id, "paid_on": p.paid_on, "amount": p.amount, "note": p.note} for p in payments[:30]
        ]
    return out


def employees(db: Session) -> list[dict]:
    """Everyone active, most owed first, then by name."""
    users = db.execute(select(User).where(User.active.is_(True)).order_by(User.name)).scalars()
    rows = [account(db, u) for u in users]
    return sorted(rows, key=lambda r: (-r["balance"], r["name"].lower()))


def set_rate(db: Session, user_id: int, rate: Decimal) -> User:
    user = _employee(db, user_id)
    user.hourly_rate = rate
    db.flush()
    return user


def log_hours(db: Session, user_id: int, day: date, hours: Decimal) -> TimeEntry:
    """A day's hours typed in, for someone who didn't clock in on the tablet."""
    _employee(db, user_id)
    start = datetime.combine(day, TYPED_START)
    entry = TimeEntry(user_id=user_id, clock_in=start, clock_out=start + timedelta(seconds=int(hours * 3600)))
    db.add(entry)
    db.flush()
    return entry


def remove_hours(db: Session, entry_id: int, user: User) -> None:
    entry = db.get(TimeEntry, entry_id)
    if entry is None:
        raise not_found(f"Hours {entry_id} not found")
    if entry.paid:
        raise bad_request("These hours were marked paid in Settings. Undo that there first.", code="shift_paid")
    delete_shift(db, entry_id, user=user)


def pay(db: Session, user_id: int, amount: Decimal, paid_on: date, note: str | None, by: User) -> EmployeePayment:
    _employee(db, user_id)
    payment = EmployeePayment(user_id=user_id, amount=amount, paid_on=paid_on,
                              note=(note or "").strip() or None, logged_by=by.id)
    db.add(payment)
    db.flush()
    return payment


def remove_payment(db: Session, payment_id: int, by: User) -> int:
    """To the trash first, like every delete; it can be restored from there."""
    payment = db.get(EmployeePayment, payment_id)
    if payment is None:
        raise not_found(f"Payment {payment_id} not found")
    employee = db.get(User, payment.user_id)
    trash.record(
        db, kind="employee_payment",
        label=f"{employee.name if employee else 'Employee'}: paid ${payment.amount} on {payment.paid_on.isoformat()}"
              + (f" ({payment.note})" if payment.note else ""),
        payload=trash.snapshot(payment, ["user_id", "paid_on", "amount", "note", "logged_by"]),
        user=by,
    )
    user_id = payment.user_id
    db.delete(payment)
    db.flush()
    return user_id
