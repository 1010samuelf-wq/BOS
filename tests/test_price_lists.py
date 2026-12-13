"""The newest price list is the current one; older lists stay as they were.

A product saved from an older list is still offered by the newer one (it may
have a new price) and saving it there updates that product rather than adding
a second. Descriptions travel from the list onto the product.
"""

from decimal import Decimal

URL = "/api/v1/product-lists"
OLD, NEW = "products_2026-10", "products_2026-11"


def _rows(client, name):
    r = client.get(f"{URL}/{name}")
    assert r.status_code == 200, r.text
    return r.json()


def _save(client, rows, name):
    r = client.post(f"{URL}/import", json={"rows": rows, "apply": True, "list": name})
    assert r.status_code == 200, r.text
    return r.json()


def _row(rows, baker):
    return next(r for r in rows if r["baker_name"] == baker)


def _products(client):
    return {p["name"]: p for p in client.get("/api/v1/products").json()}


def test_the_newest_list_is_current_and_the_old_one_is_kept(client):
    lists = client.get(URL).json()
    assert [(l["name"], l["current"]) for l in lists] == [(NEW, True), (OLD, False)]
    assert {l["name"]: l["rows"] for l in lists} == {NEW: 58, OLD: 45}


def test_new_rows_come_with_a_suggested_name_and_description(client):
    row = _row(_rows(client, NEW), "Brittle choc. log")
    assert row["name"] == "Chocolate Brittle Log"
    assert row["price"] == "125"
    assert row["note"] == "Was 135"
    assert row["description"]
    assert row["current_id"] is None


def test_the_old_list_keeps_its_notes(client):
    rows = _rows(client, OLD)
    assert len(rows) == 45
    assert all(r["description"] == "" for r in rows)
    assert any(r["note"] for r in rows)


def test_saving_a_row_keeps_the_edited_name_and_description(client):
    row = _row(_rows(client, NEW), "Lemon")
    row["name"] = "Lemon Chiffon Cake"
    row["description"] = "  Light and lemony.  "
    _save(client, [row], NEW)

    p = _products(client)["Lemon Chiffon Cake"]
    assert p["description"] == "Light and lemony."
    assert Decimal(p["price"]) == Decimal("95")
    assert "Lemon" not in {r["baker_name"] for r in _rows(client, NEW)}


def test_a_product_from_the_old_list_is_offered_again_and_updated_not_duplicated(client):
    old = _row(_rows(client, OLD), "Lemon globes")
    _save(client, [old], OLD)
    before = _products(client)[old["name"]]
    assert Decimal(before["price"]) == Decimal(old["price"])

    # Still on the new list, showing what it's sold as now.
    new = _row(_rows(client, NEW), "Lemon globes")
    assert new["current_id"] == before["id"]
    assert new["current_name"] == old["name"]
    assert Decimal(new["current_price"]) == Decimal(old["price"])

    body = _save(client, [new], NEW)
    assert [c["action"] for c in body["changes"]] == ["update"]
    saved = _products(client)
    assert list(saved) == ["Lemon Globes"]
    assert saved["Lemon Globes"]["id"] == before["id"]
    assert Decimal(saved["Lemon Globes"]["price"]) == Decimal("45")
    assert saved["Lemon Globes"]["description"] == new["description"]

    # Done on both lists now.
    assert "Lemon globes" not in {r["baker_name"] for r in _rows(client, NEW)}
    assert "Lemon globes" not in {r["baker_name"] for r in _rows(client, OLD)}


def test_saving_from_the_new_list_takes_the_row_off_the_old_one_too(client):
    _save(client, [_row(_rows(client, NEW), "Wafer wedges")], NEW)
    assert "Wafer wedges" not in {r["baker_name"] for r in _rows(client, OLD)}


def test_a_product_already_right_drops_off_when_saved(client):
    old = _row(_rows(client, OLD), "Halvah - long rectangle")
    _save(client, [old], OLD)
    new = _row(_rows(client, NEW), "Halvah - long rectangle")
    new["description"] = ""  # same name and price as the old list: nothing to change
    body = _save(client, [new], NEW)
    assert [c["action"] for c in body["changes"]] == ["unchanged"]
    assert "Halvah - long rectangle" not in {r["baker_name"] for r in _rows(client, NEW)}


def test_a_retired_product_is_not_offered_by_the_new_list(client):
    old = _row(_rows(client, OLD), "Lemon globes")
    _save(client, [old], OLD)
    pid = _products(client)[old["name"]]["id"]
    assert client.put(f"/api/v1/products/{pid}", json={"active": False}).status_code == 200
    assert "Lemon globes" not in {r["baker_name"] for r in _rows(client, NEW)}


def test_saving_everything_on_the_new_list_empties_it(client):
    rows = [r for r in _rows(client, NEW) if r["price"]]
    _save(client, rows, NEW)
    left = _rows(client, NEW)
    assert all(not r["price"] for r in left)
    assert len(left) == 58 - len(rows)


def test_an_unknown_list_name_is_refused(client):
    row = _rows(client, NEW)[0]
    r = client.post(f"{URL}/import", json={"rows": [row], "apply": True, "list": "products_9999"})
    assert r.status_code == 404
    assert _products(client) == {}


def test_a_product_description_can_be_set_and_cleared(client, make_product):
    p = make_product(name="Babka", price="20.00")
    r = client.put(f"/api/v1/products/{p['id']}", json={"description": "  Swirled.  "})
    assert r.json()["description"] == "Swirled."
    r = client.put(f"/api/v1/products/{p['id']}", json={"description": "   "})
    assert r.json()["description"] is None


def test_the_website_shows_the_description(client):
    r = client.post("/api/v1/products", json={"name": "Tart", "price": "75", "description": "Crisp."})
    assert r.status_code == 201
    assert client.get("/api/v1/public/products").json()[0]["description"] == "Crisp."


def test_a_name_typed_on_an_ipad_updates_the_product_instead_of_doubling_it(client, make_product):
    """An iPad types a curly ” for ", and a name may differ only by a plural:
    the double-checker calls those the same product, so saving must too."""
    old = make_product(name='8" Round carrot cake', price="110.00")
    row = _row(_rows(client, NEW), '8" round carrot')
    row["name"] = "8” Round Carrot Cakes"
    body = _save(client, [row], NEW)
    assert [(c["action"], c["product_id"]) for c in body["changes"]] == [("update", old["id"])]
    assert list(_products(client)) == ["8” Round Carrot Cakes"]


def test_the_new_list_offers_a_product_typed_in_by_hand_with_its_new_price(client, make_product):
    old = make_product(name="Lemon", price="100.00")
    row = _row(_rows(client, NEW), "Lemon")
    assert (row["current_id"], row["current_name"]) == (old["id"], "Lemon")
    assert next(l["rows"] for l in client.get(URL).json() if l["name"] == NEW) == 58

    _save(client, [row], NEW)
    saved = _products(client)
    assert list(saved) == ["Lemon Cake"] and saved["Lemon Cake"]["id"] == old["id"]
    assert Decimal(saved["Lemon Cake"]["price"]) == Decimal("95")
    assert "Lemon" not in {r["baker_name"] for r in _rows(client, NEW)}


# ---------------------------------------------------------------------------
# doubles, and the 🧹 clean-up of old products
# ---------------------------------------------------------------------------
def test_a_retired_double_does_not_block_saving(client, make_product):
    sold = make_product(name="Lemon Cake", price="100.00")
    retired = make_product(name="lemon cake", price="90.00")
    assert client.put(f"/api/v1/products/{retired['id']}", json={"active": False}).status_code == 200
    row = _row(_rows(client, NEW), "Lemon")
    body = _save(client, [row], NEW)
    assert [(c["action"], c["product_id"]) for c in body["changes"]] == [("update", sold["id"])]


def test_a_real_double_is_named_so_it_can_be_removed(client, make_product):
    make_product(name="Lemon Cake", price="100.00")
    make_product(name="Lemon Cakes", price="90.00")
    body = _save(client, [_row(_rows(client, NEW), "Lemon")], NEW)
    reason = body["changes"][0]["reason"]
    assert body["changes"][0]["action"] == "skip"
    assert '"Lemon Cake" ($100.00)' in reason and '"Lemon Cakes" ($90.00)' in reason and "To check" in reason


def _not_on_list(client):
    r = client.get(f"{URL}/{NEW}/not-on-list")
    assert r.status_code == 200, r.text
    return [p["name"] for p in r.json()]


def test_old_products_are_the_ones_not_from_the_new_list_and_not_waiting_on_it(client, make_product):
    make_product(name="Honey Cake", price="28.00")          # never on the new list: old
    waiting = make_product(name="Lemon Cake", price="100.00")  # the new list still offers it: not old yet
    _save(client, [_row(_rows(client, OLD), "Rum balls")], OLD)  # from the old list, not on the new: old
    _save(client, [_row(_rows(client, NEW), "Cake in a cup")], NEW)  # saved today: kept
    retired = make_product(name="Babka", price="20.00")
    client.put(f"/api/v1/products/{retired['id']}", json={"active": False})  # already off sale

    old = _not_on_list(client)
    assert "Honey Cake" in old
    assert any("Rum" in n for n in old)
    assert "Lemon Cake" not in old and "Mini Cake Cups" not in old and "Babka" not in old

    # Once the waiting one is saved from the new list it's kept too.
    _save(client, [_row(_rows(client, NEW), "Lemon")], NEW)
    assert "Lemon Cake" not in _not_on_list(client)
    assert client.get(f"/api/v1/products").json()[0]["id"]  # catalog still reads
    assert waiting["id"] in {p["id"] for p in client.get("/api/v1/products?active=true").json()}


def test_not_on_list_needs_a_real_list_and_the_settings_section(client, make_user):
    assert client.get(f"{URL}/nope/not-on-list").status_code == 404
    _, _, cashier = make_user("Cashier Cass", "cashier")
    assert cashier.get(f"{URL}/{NEW}/not-on-list").status_code == 403


# ---------------------------------------------------------------------------
# taking items the shop doesn't need off a list
# ---------------------------------------------------------------------------
def _remove(client, name, baker):
    r = client.post(f"{URL}/{name}/remove", json={"baker_name": baker})
    assert r.status_code == 204, r.text


def _count_of(client, name):
    return next(l["rows"] for l in client.get(URL).json() if l["name"] == name)


def test_an_item_not_needed_comes_off_the_new_list_and_can_come_back(client):
    _remove(client, NEW, "Tarts")
    assert "Tarts" not in {r["baker_name"] for r in _rows(client, NEW)}
    assert _count_of(client, NEW) == 57
    assert [r["baker_name"] for r in client.get(f"{URL}/{NEW}/removed").json()] == ["Tarts"]
    _remove(client, NEW, "Tarts")  # twice is harmless
    assert _count_of(client, NEW) == 57

    r = client.post(f"{URL}/{NEW}/bring-back", json={"baker_name": "Tarts"})
    assert r.status_code == 204
    assert "Tarts" in {r["baker_name"] for r in _rows(client, NEW)}
    assert client.get(f"{URL}/{NEW}/removed").json() == []


def test_the_old_list_has_its_own_removals(client):
    _remove(client, OLD, "Rum balls")
    assert "Rum balls" not in {r["baker_name"] for r in _rows(client, OLD)}
    assert _count_of(client, OLD) == 44
    assert _count_of(client, NEW) == 58  # the new list is untouched


def test_a_removed_item_no_longer_holds_back_the_old_product_clean_up(client, make_product):
    make_product(name="Lemon Cake", price="100.00")  # the new list offers to update it
    assert "Lemon Cake" not in [p["name"] for p in client.get(f"{URL}/{NEW}/not-on-list").json()]
    _remove(client, NEW, "Lemon")  # not needed after all: it's an old product now
    assert "Lemon Cake" in [p["name"] for p in client.get(f"{URL}/{NEW}/not-on-list").json()]


def test_only_items_on_the_list_can_be_removed(client, make_user):
    assert client.post(f"{URL}/{NEW}/remove", json={"baker_name": "Not on it"}).status_code == 404
    assert client.post(f"{URL}/nope/remove", json={"baker_name": "Tarts"}).status_code == 404
    _, _, cashier = make_user("Cashier Cass", "cashier")
    assert cashier.post(f"{URL}/{NEW}/remove", json={"baker_name": "Tarts"}).status_code == 403
