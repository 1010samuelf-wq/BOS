"""Clear the "Platters" and "Individual Desserts" categories

Revision ID: 0037_clear_platters_desserts
Revises: 0036_merge_pareve_cakes
Create Date: 2026-12-16

Those two were made up when the baker's price lists were typed in, and they
overlap the shop's own categories. The owner asked for their products to have
no category, so they show under "No category" in the easy app and each can be
filed in the right one. The current price list's file no longer gives them
either (the old list stays exactly as it was).

Data only, and safe to run again. The downgrade can't tell which products had
which of the two afterwards, so it leaves them as they are.
"""
import sqlalchemy as sa
from alembic import op

revision = "0037_clear_platters_desserts"
down_revision = "0036_merge_pareve_cakes"
branch_labels = None
depends_on = None

CLEARED = ("platters", "individual desserts")


def upgrade() -> None:
    op.get_bind().execute(
        sa.text("UPDATE products SET category = NULL WHERE lower(trim(category)) IN :names").bindparams(
            sa.bindparam("names", expanding=True)
        ),
        {"names": list(CLEARED)},
    )


def downgrade() -> None:
    pass
