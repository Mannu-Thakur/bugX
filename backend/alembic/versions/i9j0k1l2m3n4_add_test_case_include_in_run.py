"""add include_in_run column to test_cases

Revision ID: i9j0k1l2m3n4
Revises: h8i9j0k1l2m3
Create Date: 2026-12-26 00:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = "i9j0k1l2m3n4"
down_revision = "h8i9j0k1l2m3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if not op.get_context().as_sql:
        inspector = sa.inspect(op.get_bind())
        columns = {col["name"] for col in inspector.get_columns("test_cases")}
        if "include_in_run" in columns:
            return
    op.add_column(
        "test_cases",
        sa.Column("include_in_run", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    if not op.get_context().as_sql:
        inspector = sa.inspect(op.get_bind())
        columns = {col["name"] for col in inspector.get_columns("test_cases")}
        if "include_in_run" not in columns:
            return
    op.drop_column("test_cases", "include_in_run")
