"""Migration 0037: "Platters" and "Individual Desserts" products get no category."""

import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.database import engine


def _run_upgrade():
    path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "0037_clear_platters_desserts.py"
    spec = importlib.util.spec_from_file_location("m0037", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            mod.upgrade()


def _category_of(client, name):
    return next(p["category"] for p in client.get("/api/v1/products").json() if p["name"] == name)


def test_the_two_made_up_categories_are_cleared_and_nothing_else(client):
    for name, cat in [("Rum Balls", "Platters"), ("Custard Glasses", "Individual Desserts"),
                      ("Lemon Cake", "Cakes"), ("Rugelach", "Pareve Miniatures"), ("Pecan Cookies", "Cookies")]:
        assert client.post("/api/v1/products", json={"name": name, "price": "10", "category": cat}).status_code == 201

    _run_upgrade()
    _run_upgrade()  # safe to run twice

    assert _category_of(client, "Rum Balls") is None
    assert _category_of(client, "Custard Glasses") is None
    assert [_category_of(client, n) for n in ("Lemon Cake", "Rugelach", "Pecan Cookies")] == [
        "Cakes", "Pareve Miniatures", "Cookies"]


def test_the_new_price_list_no_longer_gives_them(client):
    rows = client.get("/api/v1/product-lists/products_2026-11").json()
    cats = {r["category"] for r in rows}
    assert "Platters" not in cats and "Individual Desserts" not in cats
    assert next(r for r in rows if r["baker_name"] == "Cake in a cup")["category"] is None
    # the old list is kept exactly as it was
    old = client.get("/api/v1/product-lists/products_2026-10").json()
    assert "Platters" in {r["category"] for r in old}


def _run(name):
    path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            mod.upgrade()


def test_cakes_become_pareve_cakes_and_dairy_cakes_stay(client):
    """0036 put pareve cakes in "Cakes"; 0038 names that category "Pareve Cakes"."""
    for name, cat in [("Honey Cake", "Pareve Cakes"), ("Lemon Cake", "Cakes"), ("Cheesecake", "Dairy Cakes")]:
        assert client.post("/api/v1/products", json={"name": name, "price": "10", "category": cat}).status_code == 201
    _run("0036_merge_pareve_cakes")
    _run("0038_cakes_are_pareve_cakes")
    _run("0038_cakes_are_pareve_cakes")  # safe to run twice
    assert [_category_of(client, n) for n in ("Honey Cake", "Lemon Cake")] == ["Pareve Cakes", "Pareve Cakes"]
    assert _category_of(client, "Cheesecake") == "Dairy Cakes"


def test_the_new_price_list_files_its_cakes_under_pareve_cakes(client):
    rows = client.get("/api/v1/product-lists/products_2026-11").json()
    assert next(r for r in rows if r["baker_name"] == "Brittle choc. log")["category"] == "Pareve Cakes"
    assert "Cakes" not in {r["category"] for r in rows}
