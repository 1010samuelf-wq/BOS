"""Products, ingredients, recipes (spec §5, §2C, §2I)."""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    false as sa_false,
    true as sa_true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Product(Base, TimestampMixin):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    category: Mapped[str | None] = mapped_column(String(100))
    # Usable in the shop at all: search, the tap grid, new orders. Turning this
    # off retires a product everywhere.
    active: Mapped[bool] = mapped_column(default=True, nullable=False)
    # Shown on the public menu. Separate from `active` on purpose — plenty of
    # things are sold at the counter but shouldn't be advertised online (a
    # seasonal item, a wholesale-only line, something not photographed yet), and
    # before this the only way to hide one from the website was to deactivate
    # it, which also took it away from staff taking orders.
    show_on_menu: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=sa_true(), nullable=False
    )
    # The cover shot. Derived: it always mirrors the first row in `photos`, and
    # the service layer keeps it in step. It stays a real column because the
    # installed tablet binaries read this field and some of them are on a
    # runtime that can no longer be updated over the air — changing the shape
    # of the payload would break them with no way to fix it remotely.
    photo_url: Mapped[str | None] = mapped_column(String(500))
    # The name on the baker's item list this product was saved from, if any.
    # It's what ties a product saved under a nicer name back to its row, so the
    # list in Settings stops offering it once it's in the catalog.
    baker_name: Mapped[str | None] = mapped_column(String(300))
    # A person looked at a flagged name (a double, or a number in it) and it's
    # meant to be that way. Cleared on rename — see services/product_flags.py.
    name_ok: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=sa_false(), nullable=False
    )
    # A sentence or two for customers and the flyer. Optional.
    description: Mapped[str | None] = mapped_column(Text)
    # The newest price list (a file stem in app/tools/data, e.g.
    # "products_2026-11") this product was saved from. A newer list keeps
    # offering a product saved from an older one, so its new price can be
    # taken; once saved from that list it drops off. NULL = typed in by hand.
    price_list: Mapped[str | None] = mapped_column(String(100))

    photos: Mapped[list["ProductPhoto"]] = relationship(
        back_populates="product",
        cascade="all, delete-orphan",
        order_by="ProductPhoto.position, ProductPhoto.id",
    )

    recipe: Mapped[Recipe | None] = relationship(
        back_populates="product", uselist=False, cascade="all, delete-orphan"
    )


class ProductPhoto(Base):
    """One image of a product. Several per product, in a chosen order.

    The first is the cover — what the grid and the tablet show; the rest are
    what a customer sees after opening the product on the website.
    """

    __tablename__ = "product_photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    # Ordering is explicit rather than by id, so a photo can be promoted to the
    # cover without re-uploading it.
    position: Mapped[int] = mapped_column(default=0, nullable=False)

    product: Mapped[Product] = relationship(back_populates="photos")


class Ingredient(Base, TimestampMixin):
    __tablename__ = "ingredients"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)  # kg/g/unit
    cost_per_unit: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False)
    low_stock_threshold: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), default=0, nullable=False
    )
    active: Mapped[bool] = mapped_column(default=True, nullable=False)


class Recipe(Base, TimestampMixin):
    __tablename__ = "recipes"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    # How many sellable units one batch of this recipe makes (e.g. 24 cupcakes),
    # so cost-per-unit = total ingredient cost / yield_qty (spec §2C).
    yield_qty: Mapped[int] = mapped_column(default=1, nullable=False)

    product: Mapped[Product] = relationship(back_populates="recipe")
    items: Mapped[list[RecipeItem]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan"
    )


class RecipeItem(Base):
    __tablename__ = "recipe_items"
    __table_args__ = (
        UniqueConstraint("recipe_id", "ingredient_id", name="uq_recipe_ingredient"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    recipe_id: Mapped[int] = mapped_column(
        ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False
    )
    ingredient_id: Mapped[int] = mapped_column(
        ForeignKey("ingredients.id", ondelete="RESTRICT"), nullable=False
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)

    recipe: Mapped[Recipe] = relationship(back_populates="items")
    ingredient: Mapped[Ingredient] = relationship()


class ProductListDismissal(Base, TimestampMixin):
    """An item on a price list that the shop doesn't need: it stops being
    offered by that list. Nothing is deleted — the row is still in the
    list's file — and taking this away ("bring back") offers it again."""

    __tablename__ = "product_list_dismissals"
    __table_args__ = (UniqueConstraint("list_name", "baker_name", name="uq_product_list_dismissal"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    list_name: Mapped[str] = mapped_column(String(100), nullable=False)
    baker_name: Mapped[str] = mapped_column(String(300), nullable=False)
    dismissed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
