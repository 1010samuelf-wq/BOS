"""employee_payments — money paid to an employee, not tied to particular hours

Revision ID: 0034_employee_payments
Revises: 0033_product_description
Create Date: 2026-12-03
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "0034_employee_payments"
down_revision = "0033_product_description"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Guarded: 0001_initial builds the whole schema from the current models.
    if "employee_payments" in inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "employee_payments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("paid_on", sa.Date(), nullable=False),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("logged_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_employee_payments_user_id", "employee_payments", ["user_id"])


def downgrade() -> None:
    if "employee_payments" in inspect(op.get_bind()).get_table_names():
        op.drop_index("ix_employee_payments_user_id", table_name="employee_payments")
        op.drop_table("employee_payments")
