"""Minimal Products / Ingredients / Recipes CRUD.

Phase 1 needs these so orders can reference real products and recipe-based
deduction has something to deduct. Writes are Admin-only (spec §4/§2I); reads
require any authenticated user.
"""

from fastapi import APIRouter, Depends, Query, UploadFile
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.core.permissions import require_any_section, require_section
from app.core.errors import bad_request, not_found
from app.database import get_db
from app.models import (
    Ingredient,
    ItemType,
    OrderItem,
    Product,
    Recipe,
    RecipeItem,
    StockLevel,
    User,
)
from app.schemas.catalog import (
    IngredientCreate,
    IngredientOut,
    IngredientUpdate,
    ProductCreate,
    ProductFlagOut,
    ProductOut,
    ProductPolishIn,
    ProductPolishOut,
    ProductUpdate,
    RecipeCreate,
    RecipeOut,
    merge_categories,
)
from app.services import product_flags, product_names, product_writer
from app.services import photos as photos_service
from app.services import product_photos
from app.services import trash as trash_service

router = APIRouter(tags=["catalog"])


# ---- Products ----
@router.post("/products", response_model=ProductOut, status_code=201)
def create_product(
    payload: ProductCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    product = Product(**payload.model_dump())
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


@router.get("/products", response_model=list[ProductOut])
def list_products(
    active: bool | None = Query(default=None),
    category: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(require_any_section("orders", "settings")),
):
    stmt = select(Product).order_by(Product.name)
    if active is not None:
        stmt = stmt.where(Product.active == active)
    # Backs the order screen's category buttons: one category at a time, so a
    # large catalog never renders as one giant grid.
    if category is not None:
        stmt = stmt.where(Product.category == category)
    # Sizes of one product side by side, smallest first (product_names.py).
    # The order screens and the installed tablet app show this order as-is.
    return sorted(db.execute(stmt).scalars().all(), key=lambda p: product_names.sort_key(p.name))


@router.get("/products/search", response_model=list[ProductOut])
def search_products(
    q: str = Query(min_length=1, description="typeahead query"),
    limit: int = Query(10, ge=1, le=50),
    db: Session = Depends(get_db),
    _: User = Depends(require_any_section("orders", "settings")),
):
    """Search-as-you-type for the order screen (spec §2A, §5).

    Substring (case-insensitive) match over active product names, ranked so
    prefix matches come first (e.g. "cro" → "Croissant" ahead of "Macaron").
    On Postgres the ILIKE is served by the `pg_trgm` GIN index on
    `products.name`; on SQLite it falls back to a plain scan (fine for tests).
    """
    like = f"%{q}%"
    stmt = (
        select(Product)
        .where(Product.active.is_(True), Product.name.ilike(like))
        .order_by(Product.name)
        .limit(200)
    )
    # Prefix matches first — on the name or on the name without its size, so
    # "chee" finds '9" Cheesecake' as readily as "9" does — then sizes of one
    # product side by side, smallest first.
    needle = q.strip().lower()

    def rank(p: Product):
        base, _ = product_names.size_parts(p.name)
        starts = p.name.lower().startswith(needle) or base.startswith(needle)
        return (0 if starts else 1, product_names.sort_key(p.name))

    return sorted(db.execute(stmt).scalars().all(), key=rank)[:limit]


@router.get("/products/categories", response_model=list[str])
def list_product_categories(
    db: Session = Depends(get_db),
    _: User = Depends(require_any_section("orders", "settings")),
):
    """Categories to offer in the product form and the order screen's buttons:
    the presets plus any staff have since created. Declared above the
    /products/{product_id} routes so "categories" isn't read as an id."""
    rows = db.execute(
        select(Product.category).distinct().where(Product.category.is_not(None))
    ).scalars().all()
    return merge_categories(rows)


@router.post("/products/polish", response_model=ProductPolishOut)
def polish_product_text(
    payload: ProductPolishIn,
    _: User = Depends(require_section("settings")),
):
    """✨ Polish a product's name, or polish / write its description. Returns
    the text for the box; the person still saves the product themselves."""
    if payload.field == "name" and not (payload.name.strip() or payload.baker_name.strip()):
        raise bad_request("Type a name first, then tap ✨.", code="nothing_to_polish")
    if payload.field == "description" and not (payload.name.strip() or payload.description.strip()):
        raise bad_request("Type the product's name first, then tap ✨.", code="nothing_to_polish")
    return product_writer.polish(
        field=payload.field, name=payload.name, description=payload.description,
        category=payload.category, baker_name=payload.baker_name,
    )


@router.get("/products/flags", response_model=list[ProductFlagOut])
def product_name_flags(
    db: Session = Depends(get_db),
    _: User = Depends(require_any_section("orders", "settings")),
):
    """Products on sale that look like a double of another, or have a number
    in the name. Declared above /products/{product_id} like categories."""
    return [
        ProductFlagOut(
            product_id=f.product_id, name=f.name, reasons=f.reasons,
            duplicate_of=f.duplicate_of, message=f.describe(),
        )
        for f in product_flags.find(db)
    ]


@router.put("/products/{product_id}", response_model=ProductOut)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    product = db.get(Product, product_id)
    if product is None:
        raise not_found(f"Product {product_id} not found")
    data = payload.model_dump(exclude_unset=True)
    # A new name hasn't been looked at: an earlier "this name is fine" was
    # about the old one.
    if "name" in data and data["name"] != product.name and "name_ok" not in data:
        data["name_ok"] = False
    for k, v in data.items():
        setattr(product, k, v)
    db.commit()
    db.refresh(product)
    return product


@router.delete("/products/{product_id}", status_code=204)
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_section("settings")),
):
    """Remove a product that was never sold.

    A product that appears on any order cannot be deleted, and that is a
    database rule as much as a policy one: ``order_items.product_id`` is NOT
    NULL with ``ondelete=RESTRICT``, so there is nowhere for the reference to
    go. Deactivate is the tool for a product you have stopped selling — order
    history and every report keep working, because each order line already
    snapshots the name and price it was sold at.

    So this is for genuine mistakes: a typo, a duplicate, something added and
    never used.
    """
    product = db.get(Product, product_id)
    if product is None:
        raise not_found(f"Product {product_id} not found")

    sold = db.scalar(
        select(func.count()).select_from(OrderItem).where(OrderItem.product_id == product_id)
    ) or 0
    if sold:
        raise bad_request(
            f"'{product.name}' is on {sold} order{'s' if sold != 1 else ''}, so deleting it "
            "would break that history. Deactivate it instead — it stays on past orders and "
            "reports but stops appearing when taking new ones.",
            code="product_in_use",
        )

    recipe = db.execute(
        select(Recipe).where(Recipe.product_id == product_id)
    ).scalar_one_or_none()

    trash_service.record(
        db,
        kind="product",
        label=f"{product.name} — ${product.price}"
        + (f" ({product.category})" if product.category else ""),
        payload={
            **trash_service.snapshot(
                product, ["name", "price", "category", "active", "show_on_menu", "photo_url"]
            ),
            # Kept for the record even though restore rebuilds only the product
            # itself: the recipe cascades away with it, and a costing nobody
            # can read back is worse than one sitting here in the snapshot.
            "had_recipe": recipe is not None,
            # Every photo, cover first, so a restore brings back the gallery,
            # not just the cover.
            "photos": [p.url for p in sorted(product.photos, key=lambda p: (p.position, p.id))],
        },
        user=user,
    )

    # No foreign key ties a stock level to a product — the table is keyed by
    # (item_type, item_id) so it can serve ingredients too — so this row has to
    # be cleared by hand or it lingers as a level for a product that is gone.
    db.execute(
        delete(StockLevel).where(
            StockLevel.item_type == ItemType.product, StockLevel.item_id == product_id
        )
    )
    db.delete(product)  # the recipe cascades
    db.commit()


@router.post("/products/{product_id}/photo", response_model=ProductOut)
async def upload_product_photo(
    product_id: int,
    file: UploadFile,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    """Upload a photo from disk (JPEG/PNG/WEBP, max 5MB) — stored in Tigris
    object storage; sets the product's photo_url to the public result."""
    product = db.get(Product, product_id)
    if product is None:
        raise not_found(f"Product {product_id} not found")

    data = await file.read()
    url = photos_service.upload_product_photo(product_id, file.content_type or "", data)
    # Appends to the gallery. Uploading a second photo used to replace the
    # first; it now adds one, and the cover only changes when nothing was set
    # or someone picks a different cover explicitly.
    product = product_photos.add_photo(db, product_id, url)
    db.commit()
    db.refresh(product)
    return product


@router.delete("/products/{product_id}/photos/{photo_id}", response_model=ProductOut)
def delete_product_photo(
    product_id: int,
    photo_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_section("settings")),
):
    """Remove one photo. Deleting the cover promotes the next one. It goes to
    the Deleted page first and can be restored from there."""
    product = product_photos.delete_photo(db, product_id, photo_id, user=user)
    db.commit()
    db.refresh(product)
    return product


@router.post("/products/{product_id}/photos/{photo_id}/to-inbox", response_model=ProductOut)
def product_photo_to_inbox(
    product_id: int,
    photo_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_section("settings")),
):
    """Matched to the wrong product: back to the Photos inbox to match again."""
    product = product_photos.to_inbox(db, product_id, photo_id, user)
    db.commit()
    db.refresh(product)
    return product


@router.post("/products/{product_id}/photos/{photo_id}/cover", response_model=ProductOut)
def set_product_cover(
    product_id: int,
    photo_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    """Make this the shot shown in the grid, on the tablet, and first on the
    website."""
    product = product_photos.make_cover(db, product_id, photo_id)
    db.commit()
    db.refresh(product)
    return product


# ---- Ingredients ----
@router.post("/ingredients", response_model=IngredientOut, status_code=201)
def create_ingredient(
    payload: IngredientCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    ingredient = Ingredient(**payload.model_dump())
    db.add(ingredient)
    db.commit()
    db.refresh(ingredient)
    return ingredient


@router.get("/ingredients", response_model=list[IngredientOut])
def list_ingredients(
    active: bool | None = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    stmt = select(Ingredient).order_by(Ingredient.name)
    if active is not None:
        stmt = stmt.where(Ingredient.active == active)
    return db.execute(stmt).scalars().all()


@router.put("/ingredients/{ingredient_id}", response_model=IngredientOut)
def update_ingredient(
    ingredient_id: int,
    payload: IngredientUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    ingredient = db.get(Ingredient, ingredient_id)
    if ingredient is None:
        raise not_found(f"Ingredient {ingredient_id} not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(ingredient, k, v)
    db.commit()
    db.refresh(ingredient)
    return ingredient


# ---- Recipes ----
@router.post("/recipes", response_model=RecipeOut, status_code=201)
def upsert_recipe(
    payload: RecipeCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    product = db.get(Product, payload.product_id)
    if product is None:
        raise bad_request(
            f"Product {payload.product_id} not found", code="unknown_product"
        )
    for item in payload.items:
        if db.get(Ingredient, item.ingredient_id) is None:
            raise bad_request(
                f"Ingredient {item.ingredient_id} not found",
                code="unknown_ingredient",
            )

    recipe = db.execute(
        select(Recipe)
        .where(Recipe.product_id == payload.product_id)
        .options(selectinload(Recipe.items))
    ).scalar_one_or_none()
    if recipe is None:
        recipe = Recipe(product_id=payload.product_id)
        db.add(recipe)
    else:
        recipe.items.clear()
        db.flush()
    recipe.yield_qty = payload.yield_qty
    recipe.items = [
        RecipeItem(ingredient_id=i.ingredient_id, quantity=i.quantity)
        for i in payload.items
    ]
    db.commit()
    db.refresh(recipe)
    return recipe


@router.get("/recipes/{product_id}", response_model=RecipeOut)
def get_recipe(
    product_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_section("settings")),
):
    recipe = db.execute(
        select(Recipe)
        .where(Recipe.product_id == product_id)
        .options(selectinload(Recipe.items))
    ).scalar_one_or_none()
    if recipe is None:
        raise not_found(f"No recipe for product {product_id}")
    return recipe
