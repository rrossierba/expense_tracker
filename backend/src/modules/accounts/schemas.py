"""Request and response schemas of the financial accounts."""

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from src.core.schemas import InputModel, PartialUpdate
from src.modules.accounts.models import AccountType


class AccountBase(BaseModel):
    """Fields shared by account creation and responses."""

    name: str = Field(
        ...,
        min_length=1,
        max_length=100,
        description="User-friendly name of the financial account",
    )
    type: AccountType = Field(
        default=AccountType.CHECKING,
        description="Type of financial account (CHECKING, SAVINGS, CREDIT_CARD, CASH, INVESTMENT)",
    )
    currency: str = Field(
        default="EUR",
        min_length=3,
        max_length=3,
        description="ISO 4217 currency code (e.g. EUR, USD)",
    )
    color: str | None = Field(
        default=None,
        max_length=30,
        description="Hex code or color string for UI representation",
    )
    icon: str | None = Field(
        default=None,
        max_length=50,
        description="Icon identifier for UI representation",
    )


class AccountCreate(AccountBase, InputModel):
    """Data to create an account."""

    initial_balance: Decimal = Field(
        default=Decimal("0.00"),
        max_digits=14,
        decimal_places=2,
        description="Starting balance when account is initialized",
    )


class AccountUpdate(PartialUpdate):
    """Partial update of an account: only the fields sent are changed."""

    nullable_fields = frozenset({"color", "icon"})

    name: str | None = Field(default=None, min_length=1, max_length=100)
    type: AccountType | None = None
    initial_balance: Decimal | None = Field(
        default=None,
        max_digits=14,
        decimal_places=2,
        description="Changes the current balance by the same difference",
    )
    color: str | None = Field(default=None, max_length=30)
    icon: str | None = Field(default=None, max_length=50)
    is_archived: bool | None = None


class AccountResponse(AccountBase):
    """An account with its current balance, in the account's currency."""

    id: uuid.UUID
    user_id: uuid.UUID
    initial_balance: Decimal
    current_balance: Decimal = Decimal("0.00")
    is_archived: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

