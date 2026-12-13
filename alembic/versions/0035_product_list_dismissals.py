"""product_list_dismissals — price list items the shop doesn't need

Revision ID: 0035_product_list_dismissals
Revises: 0034_employee_payments
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "0035_product_list_dismissals"
down_revision = "0034_employee_payments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Guarded: 0001_initial builds the whole schema from the current models.
    if "product_list_dismissals" in inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "product_list_dismissals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("list_name", sa.String(100), nullable=False),
        sa.Column("baker_name", sa.String(300), nullable=False),
        sa.Column("dismissed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("list_name", "baker_name", name="uq_product_list_dismissal"),
    )


def downgrade() -> None:
    if "product_list_dismissals" in inspect(op.get_bind()).get_table_names():
        op.drop_table("product_list_dismissals")
