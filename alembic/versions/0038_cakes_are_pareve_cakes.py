"""The cakes category is called "Pareve Cakes"

Revision ID: 0038_cakes_are_pareve_cakes
Revises: 0037_clear_platters_desserts
Create Date: 2026-12-16

0036 merged "Pareve Cakes" into "Cakes"; the owner wants the one category
named "Pareve Cakes" instead. Every product in "Cakes" moves there (Dairy
Cakes is its own category and stays). The preset list and the current price
list's file say "Pareve Cakes" too, so "Cakes" doesn't come back.

Data only, and safe to run again. The downgrade leaves products where they are.
"""
import sqlalchemy as sa
from alembic import op

revision = "0038_cakes_are_pareve_cakes"
down_revision = "0037_clear_platters_desserts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE products SET category = 'Pareve Cakes' WHERE lower(trim(category)) IN ('cakes', 'cake')"
    ))


def downgrade() -> None:
    pass
