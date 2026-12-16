from __future__ import annotations

from collections.abc import Iterable
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

# Seed categories, always offered first and in this order. Staff can add their
# own from the product form, so this is a starting point rather than a closed
# set — GET /products/categories returns these plus whatever is actually in use.
PRODUCT_CATEGORIES: list[str] = [
    "Pareve Miniatures",
    # The one cakes category (0036 merged, 0038 named it): "Cakes" isn't offered.
    "Pareve Cakes",
    "Dairy Miniatures",
    "Dairy Cakes",
    "Tarts",
    "Seasonal",
]

# Free text so a new category needs no code change, but bounded and stripped so
# " Tarts" and "Tarts" don't become two categories that look identical in a list.
ProductCategory = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


def merge_categories(in_use: Iterable[str | None]) -> list[str]:
    """The category list to show in pickers: presets first in their display
    order, then anything staff have added since, alphabetically."""
    extras = sorted({c for c in in_use if c and c not in PRODUCT_CATEGORIES})
    return PRODUCT_CATEGORIES + extras


def _description(v: str | None) -> str | None:
    """Trimmed; a blank box means no description rather than an empty one."""
    v = (v or "").strip()
    return v or None


# ---- Products ----
class ProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    price: Decimal = Field(ge=0)
    category: ProductCategory | None = None
    active: bool = True
    show_on_menu: bool = True
    photo_url: str | None = None
    description: str | None = Field(default=None, max_length=1000)

    _clean_description = field_validator("description")(_description)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    price: Decimal | None = Field(default=None, ge=0)
    category: ProductCategory | None = None
    active: bool | None = None
    show_on_menu: bool | None = None
    photo_url: str | None = None
    # "This flagged name is fine." Renaming clears it unless sent again.
    name_ok: bool | None = None
    description: str | None = Field(default=None, max_length=1000)

    _clean_description = field_validator("description")(_description)


class ProductPhotoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    url: str
    position: int


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    price: Decimal
    category: str | None
    active: bool
    show_on_menu: bool
    # The cover, kept mirroring photos[0] — see services/product_photos.py.
    photo_url: str | None
    photos: list[ProductPhotoOut] = []
    name_ok: bool = False
    description: str | None = None


class ProductPolishIn(BaseModel):
    """The ✨ in the name / description boxes. Nothing is saved."""

    field: Literal["name", "description"]
    name: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=1000)
    category: str | None = Field(default=None, max_length=100)
    baker_name: str = Field(default="", max_length=300)


class ProductPolishOut(BaseModel):
    name: str
    description: str


class ProductFlagOut(BaseModel):
    """A product on sale whose name needs a look (services/product_flags.py)."""

    product_id: int
    name: str
    reasons: list[str]  # "duplicate" | "number"
    duplicate_of: list[dict]
    message: str


class PublicProductOut(BaseModel):
    """Trimmed for the public menu site (justcakeskosher.com) — no `active`
    flag or anything internal, just what a customer needs to pick items."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    price: Decimal
    category: str | None
    photo_url: str | None
    # Just the URLs — a customer needs the pictures, not our row ids. Ordered,
    # cover first, so opening a product starts on the shot from the grid.
    photos: list[str] = []
    description: str | None = None

    @field_validator("photos", mode="before")
    @classmethod
    def _urls_only(cls, value):
        """Accept the ORM's ProductPhoto rows and keep only the URL."""
        if not value:
            return []
        return [v if isinstance(v, str) else v.url for v in value]


# ---- Ingredients ----
class IngredientCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    unit: str = Field(min_length=1, max_length=20)
    cost_per_unit: Decimal = Field(ge=0)
    low_stock_threshold: Decimal = Field(default=Decimal(0), ge=0)
    active: bool = True


class IngredientUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    unit: str | None = Field(default=None, min_length=1, max_length=20)
    cost_per_unit: Decimal | None = Field(default=None, ge=0)
    low_stock_threshold: Decimal | None = Field(default=None, ge=0)
    active: bool | None = None


class IngredientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    unit: str
    cost_per_unit: Decimal
    low_stock_threshold: Decimal
    active: bool


# ---- Recipes ----
class RecipeItemIn(BaseModel):
    ingredient_id: int
    quantity: Decimal = Field(gt=0)


class RecipeItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ingredient_id: int
    quantity: Decimal


class RecipeCreate(BaseModel):
    product_id: int
    yield_qty: int = Field(default=1, ge=1)
    items: list[RecipeItemIn] = Field(min_length=1)


class RecipeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int
    yield_qty: int
    items: list[RecipeItemOut]
