"""Add exchange rate, payee and description to recurring transactions

Revision ID: d3a8f1c6e2b7
Revises: c7d2e9a4b5f1
Create Date: 2026-12-19 15:00:00.000000

The CUSTOM frequency is removed (it had no interval and is not in the
requirements); any row using it is deactivated and set to MONTHLY.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d3a8f1c6e2b7"
down_revision: Union[str, Sequence[str], None] = "c7d2e9a4b5f1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "recurring_transactions",
        sa.Column(
            "exchange_rate",
            sa.Numeric(precision=10, scale=6),
            server_default="1",
            nullable=False,
        ),
    )
    op.add_column(
        "recurring_transactions",
        sa.Column("payee", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "recurring_transactions",
        sa.Column("description", sa.Text(), nullable=True),
    )
    op.execute(
        "UPDATE recurring_transactions SET frequency = 'MONTHLY', is_active = false "
        "WHERE frequency = 'CUSTOM'"
    )


def downgrade() -> None:
    op.drop_column("recurring_transactions", "description")
    op.drop_column("recurring_transactions", "payee")
    op.drop_column("recurring_transactions", "exchange_rate")
