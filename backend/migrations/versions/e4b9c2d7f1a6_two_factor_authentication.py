"""Two-factor authentication: TOTP state on users and recovery codes

Revision ID: e4b9c2d7f1a6
Revises: d3a8f1c6e2b7
Create Date: 2026-12-19 18:00:00.000000

users.two_factor_secret existed but was never written by the application.
It now holds an encrypted secret, so any value already there is cleared.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e4b9c2d7f1a6"
down_revision: Union[str, Sequence[str], None] = "d3a8f1c6e2b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("UPDATE users SET two_factor_secret = NULL")
    op.alter_column(
        "users",
        "two_factor_secret",
        existing_type=sa.String(length=255),
        existing_nullable=True,
        comment="TOTP secret encrypted with TOTP_ENCRYPTION_KEY (Fernet)",
    )
    op.add_column(
        "users",
        sa.Column(
            "two_factor_enabled_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="Set once the user confirmed a first code; NULL while setup is pending",
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "two_factor_last_step",
            sa.BigInteger(),
            nullable=True,
            comment="TOTP time step of the last accepted code, so a code works only once",
        ),
    )

    op.create_table(
        "recovery_codes",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("code_hash", sa.String(length=255), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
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
    )
    op.create_index(
        op.f("ix_recovery_codes_user_id"), "recovery_codes", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_recovery_codes_user_id"), table_name="recovery_codes")
    op.drop_table("recovery_codes")
    op.drop_column("users", "two_factor_last_step")
    op.drop_column("users", "two_factor_enabled_at")
    op.alter_column(
        "users",
        "two_factor_secret",
        existing_type=sa.String(length=255),
        existing_nullable=True,
        comment=None,
    )
    op.execute("UPDATE users SET two_factor_secret = NULL")
