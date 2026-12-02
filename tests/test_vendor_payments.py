"""Paying a vendor a round sum on account, not against one invoice.

The payment lowers the balance, goes into Reports as an expense on the day the
money left, and settles the oldest bills first, so the bill list shows what's
really still open.
"""

from decimal import Decimal

BASE = "/api/v1/bookkeeping/companies"


def _vendor(client, kind="payable"):
    return client.post(BASE, json={"name": "Flour Co", "type": kind}).json()["id"]


def _entry(client, cid, kind, amount, day, note=None):
    r = client.post(f"{BASE}/{cid}/entries", json={
        "entry_date": day, "type": kind, "amount": amount, "invoice_number": note,
    })
    assert r.status_code == 201, r.text
    return r.json()


def _open(company):
    return [(e["invoice_number"], Decimal(e["open_amount"])) for e in company["entries"] if e["type"] == "charge"]


def _expenses(client):
    return client.get("/api/v1/expenses").json()


def test_a_payment_on_account_settles_the_oldest_bills_first(client):
    cid = _vendor(client)
    _entry(client, cid, "charge", "100.00", "2026-11-01", "A")
    _entry(client, cid, "charge", "50.00", "2026-11-05", "B")
    _entry(client, cid, "charge", "80.00", "2026-11-09", "C")
    company = _entry(client, cid, "payment", "120.00", "2026-11-20")

    assert Decimal(company["balance"]) == Decimal("110.00")
    assert _open(company) == [("A", Decimal("0")), ("B", Decimal("30.00")), ("C", Decimal("80.00"))]
    assert [e["open_amount"] for e in company["entries"] if e["type"] == "payment"] == [None]


def test_a_vendor_payment_goes_into_reports_as_an_expense(client):
    cid = _vendor(client)
    _entry(client, cid, "charge", "300.00", "2026-11-01")
    _entry(client, cid, "payment", "175.50", "2026-11-20", "cheque 1042")
    [expense] = _expenses(client)
    assert Decimal(expense["amount"]) == Decimal("175.50")
    assert expense["spent_on"] == "2026-11-20"
    assert expense["category"] == "Vendor invoices"
    assert "Flour Co" in expense["description"] and "cheque 1042" in expense["description"]


def test_correcting_the_payment_corrects_its_expense(client):
    cid = _vendor(client)
    company = _entry(client, cid, "payment", "100.00", "2026-11-20")
    pid = company["entries"][0]["id"]
    r = client.put(f"{BASE}/{cid}/entries/{pid}", json={"amount": "90.00", "entry_date": "2026-11-21"})
    assert r.status_code == 200
    [expense] = _expenses(client)
    assert (Decimal(expense["amount"]), expense["spent_on"]) == (Decimal("90.00"), "2026-11-21")


def test_deleting_the_payment_takes_its_expense_to_the_trash(client):
    cid = _vendor(client)
    company = _entry(client, cid, "payment", "100.00", "2026-11-20")
    pid = company["entries"][0]["id"]
    assert client.delete(f"{BASE}/{cid}/entries/{pid}").status_code == 200
    assert _expenses(client) == []
    kinds = [t["kind"] for t in client.get("/api/v1/trash").json()]
    assert "expense" in kinds and "ledger_entry" in kinds


def test_a_customer_paying_us_is_not_an_expense(client):
    cid = _vendor(client, kind="receivable")
    _entry(client, cid, "charge", "200.00", "2026-11-01")
    company = _entry(client, cid, "payment", "200.00", "2026-11-10")
    assert _expenses(client) == []
    assert _open(company) == [(None, Decimal("0"))]


def test_mark_paid_and_payments_on_account_do_not_count_twice(client):
    cid = _vendor(client)
    a = _entry(client, cid, "charge", "100.00", "2026-11-01", "A")["entries"][0]["id"]
    _entry(client, cid, "charge", "60.00", "2026-11-05", "B")
    r = client.post(f"{BASE}/{cid}/entries/{a}/mark-paid", json={"paid_on": "2026-11-06"})
    assert r.status_code == 200
    company = _entry(client, cid, "payment", "40.00", "2026-11-10")
    # A was paid by Mark paid; the 40 on account goes to B, not to A again.
    assert _open(company) == [("A", Decimal("0")), ("B", Decimal("20.00"))]
    assert Decimal(company["balance"]) == Decimal("20.00")
    assert sorted(Decimal(e["amount"]) for e in _expenses(client)) == [Decimal("40.00"), Decimal("100.00")]


def test_paying_more_than_is_owed_leaves_a_credit(client):
    cid = _vendor(client)
    _entry(client, cid, "charge", "50.00", "2026-11-01")
    company = _entry(client, cid, "payment", "80.00", "2026-11-02")
    assert Decimal(company["balance"]) == Decimal("-30.00")
    assert _open(company) == [(None, Decimal("0"))]
