"""Migration 0036: "Pareve Cakes" products move into "Cakes"; nothing else moves."""

from sqlalchemy import text

from app.database import engine


def _run_upgrade():
    """Run the migration's upgrade against the test database."""
    import importlib.util
    from pathlib import Path

    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "0036_merge_pareve_cakes.py"
    spec = importlib.util.spec_from_file_location("m0036", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mod.upgrade()


def _category_of(client, name):
    return next(p["category"] for p in client.get("/api/v1/products").json() if p["name"] == name)


def test_pareve_cakes_move_into_cakes_and_nothing_else_moves(client):
    for name, cat in [("Honey Cake", "Pareve Cakes"), ("Sponge", " pareve cakes "), ("Carrot Cake", "Cakes"),
                      ("Cheesecake", "Dairy Cakes"), ("Rugelach", "Pareve Miniatures"), ("Loose", None)]:
        r = client.post("/api/v1/products", json={"name": name, "price": "10", "category": cat})
        assert r.status_code == 201, r.text
    # the API trims what's typed; put one back with odd spacing the way old rows might be
    with engine.begin() as conn:
        conn.execute(text("UPDATE products SET category = ' pareve cakes ' WHERE name = 'Sponge'"))

    _run_upgrade()
    _run_upgrade()  # safe to run twice

    assert [_category_of(client, n) for n in ("Honey Cake", "Sponge", "Carrot Cake")] == ["Cakes"] * 3
    assert _category_of(client, "Cheesecake") == "Dairy Cakes"
    assert _category_of(client, "Rugelach") == "Pareve Miniatures"
    assert _category_of(client, "Loose") is None


def test_the_pickers_offer_pareve_cakes_not_cakes(client):
    """0038 then named the merged category "Pareve Cakes"."""
    cats = client.get("/api/v1/products/categories").json()
    assert "Pareve Cakes" in cats and "Cakes" not in cats
