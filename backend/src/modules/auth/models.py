"""ORM models of the users, their refresh tokens and 2FA recovery codes."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.core.database import Base, TimestampMixin
from src.core.languages import DEFAULT_LANGUAGE

if TYPE_CHECKING:
    from src.modules.accounts.models import Account


class User(Base, TimestampMixin):
    """A registered user, identified by a lower-case email.

    Only the Argon2id hash of the password is stored. `base_currency` and
    `timezone` decide how the dashboard converts amounts and splits periods.
    """

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    password_hash: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )
    base_currency: Mapped[str] = mapped_column(
        String(3),
        default="EUR",
        nullable=False,
    )
    timezone: Mapped[str] = mapped_column(
        String(64),
        default="UTC",
        nullable=False,
    )
    language: Mapped[str] = mapped_column(
        String(2),
        default=DEFAULT_LANGUAGE,
        server_default=DEFAULT_LANGUAGE,
        nullable=False,
        comment="Language of the interface and of the Excel files",
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )
    two_factor_secret: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        comment="TOTP secret encrypted with TOTP_ENCRYPTION_KEY (Fernet)",
    )
    two_factor_enabled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="Set once the user confirmed a first code; NULL while setup is pending",
    )
    two_factor_last_step: Mapped[int | None] = mapped_column(
        BigInteger,
        nullable=True,
        comment="TOTP time step of the last accepted code, so a code works only once",
    )

    accounts: Mapped[list["Account"]] = relationship(
        "Account",
        back_populates="user",
        cascade="all, delete-orphan",
    )

    @property
    def two_factor_enabled(self) -> bool:
        """True once 2FA setup was confirmed with a first code."""
        return self.two_factor_enabled_at is not None

    def __repr__(self) -> str:
        return f"<User id={self.id} email={self.email}>"


class RefreshToken(Base, TimestampMixin):
    """Issued refresh tokens, so they can be rotated and revoked.

    `id` is the token's `jti` claim. All tokens issued from one login share a
    `family_id`: reusing a rotated token revokes the whole family.
    """

    __tablename__ = "refresh_tokens"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    family_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
        index=True,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        index=True,  # used by the daily cleanup of expired tokens
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    revoked_reason: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
        comment="rotated, logout or reuse",
    )

    def __repr__(self) -> str:
        return f"<RefreshToken id={self.id} family={self.family_id}>"


class RecoveryCode(Base, TimestampMixin):
    """One-time codes that replace the authenticator app when it is lost.

    Only an Argon2 hash is stored; the codes are shown once, when generated.
    """

    __tablename__ = "recovery_codes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    code_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    def __repr__(self) -> str:
        return f"<RecoveryCode id={self.id} user={self.user_id}>"
