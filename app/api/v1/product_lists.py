"""Product lists: load the baker's item list into the catalog, with the names
and prices edited in Settings → Products first.

The bundled CSV only supplies the starting rows. The import takes the rows
back from the screen, so a nicer name typed in is what gets saved. Preview by
default; `apply: true` writes. Gated on settings, like editing products.
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.errors import not_found
from app.core.permissions import require_section
from app.database import get_db
from app.models import User
from app.schemas.catalog import ProductOut
from app.schemas.product_list import (
    ProductListChangeOut,
    ProductListImportIn,
    ProductListImportOut,
    ProductListOfferOut,
    ProductListOut,
    ProductListRow,
)
from app.tools import product_list as pl

router = APIRouter(prefix="/product-lists", tags=["catalog"])


@router.get("", response_model=list[ProductListOut])
def list_product_lists(
    db: Session = Depends(get_db), _: User = Depends(require_section("settings"))
):
    """Each list with how many of its rows are still to do, newest first. The
    newest is the current one; the rest are old lists, kept as they were."""
    newest = pl.current()
    return [
        ProductListOut(
            name=n,
            rows=len(pl.remaining(db, pl.read_list(pl.list_path(n)), n)),
            current=n == newest,
        )
        for n in pl.lists()
    ]


@router.get("/{name}", response_model=list[ProductListOfferOut])
def get_product_list(
    name: str, db: Session = Depends(get_db), _: User = Depends(require_section("settings"))
):
    """The rows not yet in the catalog. Once a row is saved as a product (or a
    product by that name already exists) it drops off, so the list shrinks to
    what's left to do."""
    path = pl.list_path(name)
    if path is None:
        raise not_found(f"Product list {name!r} not found")
    return [
        ProductListOfferOut(
            **o.row.__dict__,
            current_id=o.product.id if o.product else None,
            current_name=o.product.name if o.product else None,
            current_price=o.product.price if o.product else None,
        )
        for o in pl.remaining(db, pl.read_list(path), name)
    ]


@router.get("/{name}/not-on-list", response_model=list[ProductOut])
def products_not_on_list(
    name: str, db: Session = Depends(get_db), _: User = Depends(require_section("settings"))
):
    """Products on sale that aren't from this list and aren't waiting on it:
    the old ones, for the 🧹 clean-up. Items the list still offers to update
    are left out, so clearing these never loses one."""
    path = pl.list_path(name)
    if path is None:
        raise not_found(f"Product list {name!r} not found")
    return pl.not_on_list(db, pl.read_list(path), name)


class ListItemIn(BaseModel):
    baker_name: str = Field(min_length=1, max_length=300)


def _row_on(name: str, baker_name: str) -> None:
    path = pl.list_path(name)
    if path is None:
        raise not_found(f"Product list {name!r} not found")
    if baker_name not in {r.baker_name for r in pl.read_list(path)}:
        raise not_found(f"{baker_name!r} isn't on {name}")


@router.get("/{name}/removed", response_model=list[ProductListRow])
def removed_items(
    name: str, db: Session = Depends(get_db), _: User = Depends(require_section("settings"))
):
    """Items taken off this list, in the list's order, to bring back."""
    path = pl.list_path(name)
    if path is None:
        raise not_found(f"Product list {name!r} not found")
    gone = pl.removed(db, name)
    return [ProductListRow(**r.__dict__) for r in pl.read_list(path) if r.baker_name in gone]


@router.post("/{name}/remove", status_code=204)
def remove_item(
    name: str, payload: ListItemIn, db: Session = Depends(get_db),
    user: User = Depends(require_section("settings")),
):
    """ "Don't need this one": the item stops being offered by this list."""
    _row_on(name, payload.baker_name)
    pl.remove_row(db, name, payload.baker_name, user.id)
    db.commit()


@router.post("/{name}/bring-back", status_code=204)
def bring_back_item(
    name: str, payload: ListItemIn, db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    _row_on(name, payload.baker_name)
    pl.bring_back(db, name, payload.baker_name)
    db.commit()


@router.post("/import", response_model=ProductListImportOut)
def import_products(
    payload: ProductListImportIn,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    if payload.list is not None and pl.list_path(payload.list) is None:
        raise not_found(f"Product list {payload.list!r} not found")
    rows = [pl.Row(**r.model_dump()) for r in payload.rows]
    changes = pl.plan(db, rows)
    if payload.apply:
        pl.apply(db, changes, payload.list)
        db.commit()
    return ProductListImportOut(
        applied=payload.apply,
        changes=[
            ProductListChangeOut(
                action=c.action,
                name=c.row.name.strip(),
                baker_name=c.row.baker_name,
                product_id=c.product_id,
                old_name=c.old_name,
                old_price=c.old_price,
                new_price=c.new_price,
                reason=c.reason or c.row.note,
            )
            for c in changes
        ],
    )
