"""Index refresh_tokens.expires_at for the daily cleanup of expired tokens

Revision ID: f2a7c4e9b8d1
Revises: e4b9c2d7f1a6
Create Date: 2026-12-19 19:00:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "f2a7c4e9b8d1"
down_revision: Union[str, Sequence[str], None] = "e4b9c2d7f1a6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        op.f("ix_refresh_tokens_expires_at"),
        "refresh_tokens",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_refresh_tokens_expires_at"), table_name="refresh_tokens")
