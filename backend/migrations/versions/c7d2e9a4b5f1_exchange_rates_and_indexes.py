"""Add exchange_rates table and composite indexes on transactions

Revision ID: c7d2e9a4b5f1
Revises: b1c4e2f7a9d3
Create Date: 2026-12-19 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c7d2e9a4b5f1"
down_revision: Union[str, Sequence[str], None] = "b1c4e2f7a9d3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "exchange_rates",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=True),
        sa.Column("base_currency", sa.String(length=3), nullable=False),
        sa.Column("quote_currency", sa.String(length=3), nullable=False),
        sa.Column("rate", sa.Numeric(precision=20, scale=10), nullable=False),
        sa.Column("rate_date", sa.Date(), nullable=False),
        sa.Column(
            "source",
            sa.Enum("ECB", "MANUAL", name="ratesource", native_enum=False, length=10),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "base_currency",
            "quote_currency",
            "rate_date",
            name="uq_exchange_rates_pair_date",
            postgresql_nulls_not_distinct=True,
        ),
    )
    op.create_index("ix_exchange_rates_user_id", "exchange_rates", ["user_id"])
    op.create_index(
        "ix_exchange_rates_lookup",
        "exchange_rates",
        ["base_currency", "quote_currency", "rate_date"],
    )

    # Every list and aggregate filters transactions by user and date range
    op.create_index(
        "ix_transactions_user_id_date", "transactions", ["user_id", "date"]
    )
    op.create_index(
        "ix_transactions_user_id_type_date",
        "transactions",
        ["user_id", "type", "date"],
    )


def downgrade() -> None:
    op.drop_index("ix_transactions_user_id_type_date", table_name="transactions")
    op.drop_index("ix_transactions_user_id_date", table_name="transactions")
    op.drop_index("ix_exchange_rates_lookup", table_name="exchange_rates")
    op.drop_index("ix_exchange_rates_user_id", table_name="exchange_rates")
    op.drop_table("exchange_rates")
