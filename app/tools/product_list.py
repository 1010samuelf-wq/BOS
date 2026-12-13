"""Load a product list (the baker's handwritten item list, typed up) into the
catalog, with the names and prices a person has edited first.

The CSV in app/tools/data is only the starting point: Settings → Products shows
every row with an editable name and price, and what gets saved is what the
person sent back. So `plan` and `apply` work on rows passed in, not on the file.

A row matches an existing product by its new name, by the baker's name the
product was saved from (`Product.baker_name`), or by a product typed in under
the baker's name (all compared the way the double-checker compares names). A match is renamed/re-priced rather than added
again, so importing twice — or after typing the baker's name in by hand — never
makes duplicates. New products are sellable at once (active) but kept off the
public website (show_on_menu False) until someone has looked at them and added
a photo. Nothing is deleted or deactivated.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Product, ProductListDismissal
from app.services.product_flags import name_key


def normalise(name: str) -> str:
    """The key two names share if they're the same product: the one the
    double-checker uses, so case, spacing, punctuation (an iPad's curly ” for
    a typed "), "&"/"and" and plurals don't make a second product."""
    return name_key(name)

LISTS_DIR = Path(__file__).resolve().parent / "data"
_PREFIX = "products_"


@dataclass
class Row:
    name: str
    baker_name: str
    price: str
    category: str | None
    note: str = ""
    include: bool = True
    description: str = ""


@dataclass
class Change:
    action: str  # "add" | "update" | "unchanged" | "skip" | "excluded"
    row: Row
    product_id: int | None = None
    old_name: str | None = None
    old_price: Decimal | None = None
    new_price: Decimal | None = None
    reason: str = ""
    old_description: str | None = None


def lists() -> list[str]:
    """Names (file stems) of the bundled product lists, newest first."""
    return sorted((p.stem for p in LISTS_DIR.glob(f"{_PREFIX}*.csv")), reverse=True)


def current() -> str | None:
    """The list Settings opens on: the newest. The others are shown as old."""
    names = lists()
    return names[0] if names else None


def list_path(name: str) -> Path | None:
    """Looked up from the listing, never joined onto the directory, so a name
    can't climb out of it."""
    return LISTS_DIR / f"{name}.csv" if name in lists() else None


def read_list(path: Path) -> list[Row]:
    with path.open(newline="", encoding="utf-8") as f:
        return [
            Row(
                name=r["name"].strip(),
                baker_name=(r.get("baker_name") or "").strip(),
                price=r["price"].strip(),
                category=(r.get("category") or "").strip() or None,
                note=(r.get("note") or "").strip(),
                description=(r.get("description") or "").strip(),
            )
            for r in csv.DictReader(f)
            if r["name"].strip()
        ]


def _price(text: str) -> Decimal | None:
    try:
        value = Decimal(text.strip().lstrip("$"))
    except (InvalidOperation, AttributeError):
        return None
    if not value.is_finite() or value < 0 or value >= Decimal("100000000"):
        return None
    return value.quantize(Decimal("0.01"))


@dataclass
class _Catalog:
    by_name: dict[str, list[Product]]
    by_baker: dict[str, list[Product]]

    def match(self, row: Row) -> list[Product]:
        """The products a row already is. The new name wins if it's in the
        catalog; otherwise the baker's name finds one saved from this list
        under a nicer name, or one typed in by hand before it had one."""
        baker = normalise(row.baker_name) if row.baker_name else ""
        name = normalise(row.name)
        return (
            (self.by_name.get(name) if name else None)
            or (self.by_baker.get(baker) if baker else None)
            or (self.by_name.get(baker) if baker else None)
            or []
        )


def _catalog(db: Session) -> _Catalog:
    cat = _Catalog({}, {})
    for p in db.execute(select(Product)).scalars():
        if key := normalise(p.name):
            cat.by_name.setdefault(key, []).append(p)
        if p.baker_name and (key := normalise(p.baker_name)):
            cat.by_baker.setdefault(key, []).append(p)
    return cat


def _live(matches: list[Product]) -> list[Product]:
    """When a name matches several products, the ones on sale are the real
    candidates: a retired double mustn't block saving the one that's sold."""
    on_sale = [m for m in matches if m.active]
    return on_sale or matches


def removed(db: Session, list_name: str) -> set[str]:
    """The baker's names of the items taken off this list ("don't need")."""
    return set(db.scalars(
        select(ProductListDismissal.baker_name).where(ProductListDismissal.list_name == list_name)
    ))


def remove_row(db: Session, list_name: str, baker_name: str, user_id: int | None) -> None:
    if baker_name not in removed(db, list_name):
        db.add(ProductListDismissal(list_name=list_name, baker_name=baker_name, dismissed_by=user_id))
        db.flush()


def bring_back(db: Session, list_name: str, baker_name: str) -> None:
    row = db.scalar(select(ProductListDismissal).where(
        ProductListDismissal.list_name == list_name, ProductListDismissal.baker_name == baker_name))
    if row is not None:
        db.delete(row)  # a flag, not data: the item itself never left the list's file
        db.flush()


def not_on_list(db: Session, rows: list[Row], list_name: str) -> list[Product]:
    """Products on sale that this list doesn't settle or still offer: not
    saved from it (or a newer one), and not matched by any of its rows, so
    taking them off sale can't lose an item still waiting to be saved. An item
    taken off the list doesn't count as offered: it isn't needed."""
    cat = _catalog(db)
    gone = removed(db, list_name)
    offered = {p.id for r in rows if r.baker_name not in gone for p in cat.match(r)}
    return [
        p for p in db.execute(select(Product).where(Product.active.is_(True)).order_by(Product.name)).scalars()
        if (p.price_list is None or p.price_list < list_name) and p.id not in offered
    ]


def _done(p: Product, list_name: str | None) -> bool:
    """Whether a product already settles a row of `list_name`: it was saved
    from this list or a newer one. Retired ones do too: they were dealt with,
    and come back from the Deleted page, not a list. One typed in by hand (no
    list) or saved from an older list doesn't — the list may have a new price
    and description for it, so the row stays, showing what's sold now, and
    saving it updates that product."""
    return (
        not p.active
        or list_name is None
        or (p.price_list is not None and p.price_list >= list_name)
    )


@dataclass
class Offer:
    row: Row
    # The product this row would update, when it's already sold from an
    # older list — shown so the person sees what changes.
    product: Product | None = None


def remaining(db: Session, rows: list[Row], list_name: str | None = None) -> list[Offer]:
    """The rows still to do — what Settings needs to offer. A row is done once
    a product settles it (see `_done`), or once it's taken off the list."""
    cat = _catalog(db)
    gone = removed(db, list_name) if list_name else set()
    out: list[Offer] = []
    for r in rows:
        if r.baker_name in gone:
            continue
        matches = _live(cat.match(r))
        if not matches:
            out.append(Offer(r))
        elif not any(_done(p, list_name) for p in matches):
            out.append(Offer(r, matches[0] if len(matches) == 1 else None))
    return out


def plan(db: Session, rows: list[Row]) -> list[Change]:
    cat = _catalog(db)

    # Two rows given the same name would save as two identical-looking
    # products; flag every one of them rather than silently picking one.
    counts: dict[str, int] = {}
    for r in rows:
        if r.include and r.name.strip():
            counts[normalise(r.name)] = counts.get(normalise(r.name), 0) + 1

    changes: list[Change] = []
    for row in rows:
        if not row.include:
            changes.append(Change("excluded", row))
            continue
        name = row.name.strip()
        price = _price(row.price)
        if not name:
            changes.append(Change("skip", row, reason="needs a name"))
            continue
        if len(name) > 200:
            changes.append(Change("skip", row, reason="name is longer than 200 characters"))
            continue
        if price is None:
            changes.append(Change("skip", row, reason="needs a price, e.g. 48 or 5.50"))
            continue
        if counts.get(normalise(name), 0) > 1:
            changes.append(Change("skip", row, reason="two rows have this name"))
            continue

        matches = _live(cat.match(row))
        if len(matches) > 1:
            names = " and ".join(f'"{m.name}" (${m.price})' for m in matches[:3])
            changes.append(Change(
                "skip", row,
                reason=f"Already in Products {len(matches)} times: {names}. "
                       "Remove the extra one (⚠️ To check), then Save.",
            ))
            continue
        if not matches:
            changes.append(Change("add", row, new_price=price))
            continue

        p = matches[0]
        same_description = not row.description.strip() or (p.description or "") == row.description.strip()
        action = "unchanged" if p.name == name and p.price == price and same_description else "update"
        changes.append(Change(action, row, p.id, p.name, p.price, price, old_description=p.description))
    return changes


def apply(db: Session, changes: list[Change], list_name: str | None = None) -> None:
    """Write the plan. `list_name` is the list the rows came from: each product
    saved (or found already right) is stamped with it, so that list stops
    offering it. A product never goes back to an older list."""
    for c in changes:
        description = c.row.description.strip() or None
        if c.action == "add":
            db.add(Product(
                name=c.row.name.strip(),
                price=c.new_price,
                category=c.row.category,
                active=True,
                show_on_menu=False,
                baker_name=c.row.baker_name or None,
                description=description,
                price_list=list_name,
            ))
        elif c.action in ("update", "unchanged"):
            p = db.get(Product, c.product_id)
            p.name = c.row.name.strip()
            p.price = c.new_price
            if c.row.baker_name:
                p.baker_name = c.row.baker_name
            if description:
                p.description = description
            if list_name and (p.price_list is None or p.price_list < list_name):
                p.price_list = list_name
    db.flush()
