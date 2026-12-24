"""ORM model of the exchange rates."""

import enum
import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import Date, Enum, ForeignKey, Index, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.core.database import Base, TimestampMixin


class RateSource(str, enum.Enum):
    """Origin of an exchange rate."""

    ECB = "ECB"  # euro foreign exchange reference rates, shared by all users
    MANUAL = "MANUAL"  # entered by one user, visible and used only for them


class ExchangeRate(Base, TimestampMixin):
    """1 unit of `base_currency` = `rate` units of `quote_currency` on `rate_date`.

    ECB rows have no user and base EUR. Manual rows belong to one user and take
    precedence over ECB rates for that user.
    """

    __tablename__ = "exchange_rates"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "base_currency",
            "quote_currency",
            "rate_date",
            name="uq_exchange_rates_pair_date",
            postgresql_nulls_not_distinct=True,
        ),
        Index(
            "ix_exchange_rates_lookup",
            "base_currency",
            "quote_currency",
            "rate_date",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    base_currency: Mapped[str] = mapped_column(String(3), nullable=False)
    quote_currency: Mapped[str] = mapped_column(String(3), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(20, 10), nullable=False)
    rate_date: Mapped[date] = mapped_column(Date, nullable=False)
    source: Mapped[RateSource] = mapped_column(
        Enum(RateSource, native_enum=False, length=10), nullable=False
    )

    def __repr__(self) -> str:
        return (
            f"<ExchangeRate 1 {self.base_currency} = {self.rate} "
            f"{self.quote_currency} on {self.rate_date} ({self.source})>"
        )
