from decimal import Decimal

from pydantic import BaseModel, Field


class ProductListOut(BaseModel):
    name: str
    rows: int
    # The newest list, which Settings opens on; the rest are shown as old.
    current: bool = False


class ProductListRow(BaseModel):
    name: str = Field(max_length=300)
    baker_name: str = Field(default="", max_length=300)
    price: str = Field(max_length=30)
    category: str | None = Field(default=None, max_length=100)
    note: str = Field(default="", max_length=500)
    include: bool = True
    description: str = Field(default="", max_length=1000)


class ProductListOfferOut(ProductListRow):
    # Set when the row is already sold (saved from an older list): saving it
    # updates that product rather than adding one.
    current_id: int | None = None
    current_name: str | None = None
    current_price: Decimal | None = None


class ProductListImportIn(BaseModel):
    rows: list[ProductListRow] = Field(max_length=500)
    apply: bool = False
    # The list these rows came from, so saved products drop off it.
    list: str | None = Field(default=None, max_length=100)


class ProductListChangeOut(BaseModel):
    action: str  # add | update | unchanged | skip | excluded
    name: str
    baker_name: str
    product_id: int | None
    old_name: str | None
    old_price: Decimal | None
    new_price: Decimal | None
    reason: str


class ProductListImportOut(BaseModel):
    applied: bool
    changes: list[ProductListChangeOut]
