"""add missing covering indexes on foreign key columns

Revision ID: j0k1l2m3n4o5
Revises: i9j0k1l2m3n4
Create Date: 2026-12-26 16:15:00
"""
from alembic import op
import sqlalchemy as sa


revision = "j0k1l2m3n4o5"
down_revision = "i9j0k1l2m3n4"
branch_labels = None
depends_on = None

_INDEXES = [
    ("ix_battle_players_battle_id", "battle_players", ["battle_id"]),
    ("ix_battles_problem_id", "battles", ["problem_id"]),
    ("ix_problem_tags_tag_id", "problem_tags", ["tag_id"]),
    ("ix_submission_results_test_case_id", "submission_results", ["test_case_id"]),
    ("ix_user_problem_progress_best_submission_id", "user_problem_progress", ["best_submission_id"]),
    ("ix_user_problems_problem_id", "user_problems", ["problem_id"]),
]


def upgrade() -> None:
    if op.get_context().as_sql:
        for index_name, table_name, columns in _INDEXES:
            op.create_index(index_name, table_name, columns, unique=False)
        return
    inspector = sa.inspect(op.get_bind())
    for index_name, table_name, columns in _INDEXES:
        existing = {idx["name"] for idx in inspector.get_indexes(table_name)}
        if index_name not in existing:
            op.create_index(index_name, table_name, columns, unique=False)


def downgrade() -> None:
    if op.get_context().as_sql:
        for index_name, table_name, _columns in reversed(_INDEXES):
            op.drop_index(index_name, table_name=table_name)
        return
    inspector = sa.inspect(op.get_bind())
    for index_name, table_name, _columns in reversed(_INDEXES):
        existing = {idx["name"] for idx in inspector.get_indexes(table_name)}
        if index_name in existing:
            op.drop_index(index_name, table_name=table_name)
