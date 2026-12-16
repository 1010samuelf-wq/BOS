"""Merge the "Pareve Cakes" category into "Cakes"

Revision ID: 0036_merge_pareve_cakes
Revises: 0035_product_list_dismissals
Create Date: 2026-12-16

The owner asked for one cakes category. Products filed under "Pareve Cakes"
(any spelling of it) move to "Cakes"; the preset list in schemas/catalog.py
offers "Cakes" in its place, so the old name doesn't come back in pickers.

Data only, and safe to run again: it only touches rows still on the old name.
The downgrade can't tell which cakes were pareve afterwards, so it leaves the
products where they are.
"""
import sqlalchemy as sa
from alembic import op

revision = "0036_merge_pareve_cakes"
down_revision = "0035_product_list_dismissals"
branch_labels = None
depends_on = None

OLD_NAMES = ("pareve cakes", "pareve cake", "parve cakes", "parve cake")


def upgrade() -> None:
    op.get_bind().execute(
        sa.text("UPDATE products SET category = 'Cakes' WHERE lower(trim(category)) IN :old").bindparams(
            sa.bindparam("old", expanding=True)
        ),
        {"old": list(OLD_NAMES)},
    )


def downgrade() -> None:
    pass
