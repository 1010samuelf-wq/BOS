"""products.description and products.price_list

Revision ID: 0033_product_description
Revises: 0032_product_name_ok
Create Date: 2026-11-29

price_list records which bundled price list a product was saved from. The only
list before this one set baker_name, so a product with a baker_name came from
it: those are stamped with it, so the newer list offers them for a re-price.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "0033_product_description"
down_revision = "0032_product_name_ok"
branch_labels = None
depends_on = None

FIRST_LIST = "products_2026-10"


def _has_column(bind, table: str, column: str) -> bool:
    return column in {c["name"] for c in inspect(bind).get_columns(table)}


def upgrade() -> None:
    # Guarded: 0001_initial builds the whole schema from the current models.
    bind = op.get_bind()
    if not _has_column(bind, "products", "description"):
        op.add_column("products", sa.Column("description", sa.Text(), nullable=True))
    if not _has_column(bind, "products", "price_list"):
        op.add_column("products", sa.Column("price_list", sa.String(100), nullable=True))
    # Outside the guard: on a database built by 0001 the column already exists
    # but the stamp is still owed. Only fills blanks, so it's safe to re-run.
    bind.execute(
        sa.text(
            "UPDATE products SET price_list = :name "
            "WHERE baker_name IS NOT NULL AND price_list IS NULL"
        ),
        {"name": FIRST_LIST},
    )


def downgrade() -> None:
    bind = op.get_bind()
    for column in ("price_list", "description"):
        if _has_column(bind, "products", column):
            op.drop_column("products", column)
