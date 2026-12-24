"""Widen the exchange rates of transfers from Numeric(10, 6) to Numeric(20, 10)

Revision ID: a6d1e8c3b5f4
Revises: f2a7c4e9b8d1
Create Date: 2026-12-24 12:00:00.000000

Same type as exchange_rates.rate. Rates above 9999 (EUR to IDR) did not fit and
very small ones (IDR to EUR) lost precision. Existing values do not change.

The downgrade rounds the rates to 6 decimals, and fails if one does not fit.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a6d1e8c3b5f4"
down_revision: Union[str, Sequence[str], None] = "f2a7c4e9b8d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("transactions", "recurring_transactions")


def upgrade() -> None:
    for table in TABLES:
        op.alter_column(
            table,
            "exchange_rate",
            existing_type=sa.Numeric(precision=10, scale=6),
            type_=sa.Numeric(precision=20, scale=10),
            existing_nullable=False,
        )


def downgrade() -> None:
    for table in TABLES:
        op.alter_column(
            table,
            "exchange_rate",
            existing_type=sa.Numeric(precision=20, scale=10),
            type_=sa.Numeric(precision=10, scale=6),
            existing_nullable=False,
        )
