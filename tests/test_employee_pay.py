"""Bookkeeping -> Employees: hours earn, payments of any amount count off.

The balance is what unpaid hours earned (hours x rate) minus every payment
made here; payments aren't tied to particular hours.
"""

from datetime import date
from decimal import Decimal

BASE = "/api/v1/payroll"


def _employee(client, make_user, name="Sarah", rate="20.00"):
    uid, _, _ = make_user(name, "cashier")
    r = client.put(f"{BASE}/employees/{uid}/rate", json={"hourly_rate": rate})
    assert r.status_code == 200, r.text
    return uid


def _hours(client, uid, hours, day="2026-11-30"):
    r = client.post(f"{BASE}/employees/{uid}/hours", json={"day": day, "hours": hours})
    assert r.status_code == 201, r.text
    return r.json()


def _pay(client, uid, amount, day="2026-12-01", note=None):
    r = client.post(f"{BASE}/employees/{uid}/payments", json={"paid_on": day, "amount": amount, "note": note})
    assert r.status_code == 201, r.text
    return r.json()


def _money(body, key):
    return Decimal(body[key])


def test_hours_earn_and_payments_of_any_amount_count_off(client, make_user):
    uid = _employee(client, make_user)
    body = _hours(client, uid, "6")
    assert (_money(body, "hours"), _money(body, "earned"), _money(body, "balance")) == (
        Decimal("6.00"), Decimal("120.00"), Decimal("120.00"))
    body = _hours(client, uid, "3.5", day="2026-12-01")
    assert _money(body, "earned") == Decimal("190.00")

    body = _pay(client, uid, "150", note="cash")
    assert (_money(body, "paid"), _money(body, "balance")) == (Decimal("150.00"), Decimal("40.00"))
    assert body["payments"][0]["note"] == "cash"

    body = _pay(client, uid, "60")
    assert _money(body, "balance") == Decimal("-20.00")  # paid ahead


def test_a_typed_day_shows_on_that_day(client, make_user):
    uid = _employee(client, make_user)
    body = _hours(client, uid, "8", day="2026-11-27")
    assert body["shifts"][0]["day"] == "2026-11-27" and Decimal(body["shifts"][0]["hours"]) == Decimal("8.00")


def test_clocked_shifts_count_and_ones_paid_in_settings_do_not(client, make_user):
    uid = _employee(client, make_user)
    eid = client.post("/api/v1/time/entries", json={
        "user_id": uid, "clock_in": "2026-11-30T13:00:00+00:00", "clock_out": "2026-11-30T17:00:00+00:00",
    }).json()["id"]
    body = client.get(f"{BASE}/employees/{uid}").json()
    assert _money(body, "earned") == Decimal("80.00")

    client.post("/api/v1/time/entries/mark-paid", json={"ids": [eid], "paid": True})
    body = client.get(f"{BASE}/employees/{uid}").json()
    assert _money(body, "earned") == Decimal("0.00") and _money(body, "balance") == Decimal("0.00")


def test_the_list_puts_the_most_owed_first(client, make_user):
    a = _employee(client, make_user, "Avi", "15.00")
    b = _employee(client, make_user, "Bella", "20.00")
    _hours(client, a, "2")
    _hours(client, b, "5")
    names = [e["name"] for e in client.get(f"{BASE}/employees").json()]
    assert names.index("Bella") < names.index("Avi")


def test_removing_hours_and_payments(client, make_user):
    uid = _employee(client, make_user)
    body = _hours(client, uid, "4")
    shift = body["shifts"][0]["id"]
    body = _pay(client, uid, "50")
    payment = body["payments"][0]["id"]

    body = client.delete(f"{BASE}/payments/{payment}").json()
    assert _money(body, "paid") == Decimal("0.00")
    body = client.delete(f"{BASE}/hours/{shift}").json()
    assert _money(body, "earned") == Decimal("0.00")

    # The payment went to the trash first, and comes back from there.
    item = next(t for t in client.get("/api/v1/trash").json() if t["kind"] == "employee_payment")
    assert client.post(f"/api/v1/trash/{item['id']}/restore").status_code == 200
    assert _money(client.get(f"{BASE}/employees/{uid}").json(), "paid") == Decimal("50.00")


def test_payments_are_labor_in_reports_on_the_day_paid(client, make_user):
    uid = _employee(client, make_user)
    _hours(client, uid, "10")  # earned, but not paid: not a cost yet
    _pay(client, uid, "135.50", day="2026-12-01")
    on_the_day = client.get("/api/v1/reports/summary", params={"from": "2026-12-01", "to": "2026-12-01"}).json()
    assert Decimal(on_the_day["labor_cost"]) == Decimal("135.50")
    day_before = client.get("/api/v1/reports/summary", params={"from": "2026-11-30", "to": "2026-11-30"}).json()
    assert Decimal(day_before["labor_cost"]) == Decimal("0")


def test_bad_amounts_are_refused(client, make_user):
    uid = _employee(client, make_user)
    assert client.post(f"{BASE}/employees/{uid}/hours", json={"day": "2026-12-01", "hours": "0"}).status_code == 400
    assert client.post(f"{BASE}/employees/{uid}/hours", json={"day": "2026-12-01", "hours": "30"}).status_code == 400
    assert client.post(f"{BASE}/employees/{uid}/payments", json={"paid_on": "2026-12-01", "amount": "-5"}).status_code == 400
    assert client.get(f"{BASE}/employees/99999").status_code == 404


def test_it_needs_the_bookkeeping_section(client, make_user):
    uid = _employee(client, make_user)
    _, _, cashier = make_user("Cashier Cass", "cashier")
    assert cashier.get(f"{BASE}/employees").status_code == 403
    assert cashier.post(f"{BASE}/employees/{uid}/payments",
                        json={"paid_on": date.today().isoformat(), "amount": "10"}).status_code == 403
