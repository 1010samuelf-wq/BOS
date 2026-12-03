"""Bookkeeping: a simple accounts payable/receivable ledger per company.

A Company is either `payable` (a supplier we owe) or `receivable` (a party
that owes us). Its balance is derived — never stored — as the sum of its
`charge` entries minus its `payment` entries, so it's always consistent with
the entries and never needs a reconciliation step.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, Enum as SAEnum, ForeignKey, Numeric, String, Text, true as sa_true
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin
from app.models.enums import CompanyType, LedgerEntryType


class Company(Base, TimestampMixin):
    __tablename__ = "bookkeeping_companies"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    type: Mapped[CompanyType] = mapped_column(SAEnum(CompanyType, name="bookkeeping_company_type"), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=sa_true(), nullable=False)

    entries: Mapped[list["LedgerEntry"]] = relationship(
        back_populates="company", cascade="all, delete-orphan", order_by="LedgerEntry.entry_date"
    )

    @property
    def balance(self) -> Decimal:
        """Derived, never stored — sum(charges) - sum(payments). Positive means
        money is owed in the direction implied by `type` (we owe them if
        payable, they owe us if receivable)."""
        total = Decimal(0)
        for e in self.entries:
            total += e.amount if e.type == LedgerEntryType.charge else -e.amount
        return total

    def open_amounts(self) -> dict[int, Decimal]:
        """How much of each charge is still unpaid. Payments made on account
        (not through "Mark paid" on one invoice) settle the oldest charges
        first, so paying a vendor a round sum clears bills in the order they
        came. Derived, like the balance: nothing to keep in step."""
        linked = {e.payment_entry_id for e in self.entries if e.payment_entry_id}
        pool = sum(
            (e.amount for e in self.entries if e.type == LedgerEntryType.payment and e.id not in linked),
            Decimal(0),
        )
        out: dict[int, Decimal] = {}
        charges = sorted((e for e in self.entries if e.type == LedgerEntryType.charge),
                         key=lambda e: (e.entry_date, e.id))
        for e in charges:
            if e.paid_on is not None:
                out[e.id] = Decimal(0)
                continue
            covered = min(pool, e.amount)
            pool -= covered
            out[e.id] = e.amount - covered
        return out


class EmployeePayment(Base, TimestampMixin):
    """Money paid to an employee: any amount, any day. It isn't tied to
    particular hours — the employee's balance is what their unpaid hours
    earned minus these payments (services/payroll.py), the same way a
    vendor's balance is bills minus payments."""

    __tablename__ = "employee_payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    paid_on: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)  # "cash", "cheque 301", ...
    logged_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class LedgerEntry(Base, TimestampMixin):
    __tablename__ = "bookkeeping_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("bookkeeping_companies.id"), nullable=False, index=True)
    company: Mapped["Company"] = relationship(back_populates="entries")

    entry_date: Mapped[date] = mapped_column(Date, nullable=False)
    type: Mapped[LedgerEntryType] = mapped_column(SAEnum(LedgerEntryType, name="bookkeeping_entry_type"), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    # The supplier's invoice number. Free text on purpose: invoice numbers
    # are strings, not integers — they carry prefixes and leading zeros that
    # a numeric column would quietly eat.
    invoice_number: Mapped[str | None] = mapped_column(Text)
    logged_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))

    # A vendor invoice (a charge) marked paid. Paying records two things that
    # live on: the payment line on this ledger and an Expense, so the money
    # shows in Reports on the day it left. These point at both, so the invoice
    # can show "Paid" and an undo can remove exactly what it added.
    paid_on: Mapped[date | None] = mapped_column(Date)
    payment_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("bookkeeping_entries.id", ondelete="SET NULL")
    )
    # On a vendor invoice: the Expense its "Mark paid" made. On a payment to a
    # vendor made on account: that payment's own Expense, so it reaches Reports.
    expense_id: Mapped[int | None] = mapped_column(ForeignKey("expenses.id", ondelete="SET NULL"))

    @property
    def open_amount(self) -> Decimal | None:
        """A charge's unpaid part after payments on account (see
        Company.open_amounts); None for a payment line."""
        if self.type != LedgerEntryType.charge:
            return None
        return self.company.open_amounts().get(self.id)
