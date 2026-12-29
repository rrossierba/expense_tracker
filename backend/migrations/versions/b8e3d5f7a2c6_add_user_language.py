"""Add the language of the users

Revision ID: b8e3d5f7a2c6
Revises: a6d1e8c3b5f4
Create Date: 2026-12-28 12:00:00.000000

Existing users get Italian, until now the only language of the interface.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b8e3d5f7a2c6"
down_revision: Union[str, Sequence[str], None] = "a6d1e8c3b5f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "language",
            sa.String(length=2),
            server_default="it",
            nullable=False,
            comment="Language of the interface and of the Excel files",
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "language")
