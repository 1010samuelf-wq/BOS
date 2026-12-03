"""Bookkeeping -> Employees: hours earned, payments made, balance owed.

Gated on the bookkeeping section, like the rest of Bookkeeping: whoever pays
the vendors pays the staff. See services/payroll.py for the arithmetic.
"""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.auth import current_user
from app.core.permissions import require_section
from app.database import get_db
from app.models import User
from app.services import payroll

router = APIRouter(prefix="/payroll", tags=["payroll"], dependencies=[Depends(require_section("bookkeeping"))])


class EmployeeAccountOut(BaseModel):
    id: int
    name: str
    hourly_rate: Decimal
    hours: Decimal      # hours worked and not yet settled
    earned: Decimal     # those hours x the rate
    paid: Decimal       # every payment made in Bookkeeping
    balance: Decimal    # earned - paid; negative = paid ahead
    clocked_in: bool


class ShiftOut(BaseModel):
    id: int
    day: date
    hours: Decimal | None  # None while still clocked in
    paid: bool             # marked paid the older way, in Settings
    earned: Decimal | None


class PaymentOut(BaseModel):
    id: int
    paid_on: date
    amount: Decimal
    note: str | None


class EmployeeDetailOut(EmployeeAccountOut):
    shifts: list[ShiftOut]
    payments: list[PaymentOut]


class RateIn(BaseModel):
    hourly_rate: Decimal = Field(ge=0, le=1000)


class HoursIn(BaseModel):
    day: date
    hours: Decimal = Field(gt=0, le=24)


class PaymentIn(BaseModel):
    paid_on: date
    amount: Decimal = Field(gt=0, le=100000)
    note: str | None = Field(default=None, max_length=200)


def _detail(db: Session, user_id: int) -> dict:
    return payroll.account(db, payroll._employee(db, user_id), detail=True)


@router.get("/employees", response_model=list[EmployeeAccountOut])
def list_employees(db: Session = Depends(get_db)):
    return payroll.employees(db)


@router.get("/employees/{user_id}", response_model=EmployeeDetailOut)
def get_employee(user_id: int, db: Session = Depends(get_db)):
    return _detail(db, user_id)


@router.put("/employees/{user_id}/rate", response_model=EmployeeDetailOut)
def set_rate(user_id: int, payload: RateIn, db: Session = Depends(get_db)):
    payroll.set_rate(db, user_id, payload.hourly_rate)
    db.commit()
    return _detail(db, user_id)


@router.post("/employees/{user_id}/hours", response_model=EmployeeDetailOut, status_code=201)
def add_hours(user_id: int, payload: HoursIn, db: Session = Depends(get_db)):
    payroll.log_hours(db, user_id, payload.day, payload.hours)
    db.commit()
    return _detail(db, user_id)


@router.delete("/hours/{entry_id}", response_model=EmployeeDetailOut)
def remove_hours(entry_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    from app.models.misc import TimeEntry

    entry = db.get(TimeEntry, entry_id)
    owner = entry.user_id if entry else None
    payroll.remove_hours(db, entry_id, user)
    db.commit()
    return _detail(db, owner)


@router.post("/employees/{user_id}/payments", response_model=EmployeeDetailOut, status_code=201)
def add_payment(user_id: int, payload: PaymentIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    payroll.pay(db, user_id, payload.amount, payload.paid_on, payload.note, user)
    db.commit()
    return _detail(db, user_id)


@router.delete("/payments/{payment_id}", response_model=EmployeeDetailOut)
def remove_payment(payment_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    owner = payroll.remove_payment(db, payment_id, user)
    db.commit()
    return _detail(db, owner)
