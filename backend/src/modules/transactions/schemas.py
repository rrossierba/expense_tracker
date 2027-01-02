"""Request and response schemas of the transactions and recurring transactions."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.core.periods import InputDate, InputDateTime
from src.core.schemas import ConvertedTotals, InputModel, PartialUpdate
from src.modules.categories.schemas import TagResponse
from src.modules.transactions.models import RecurrenceFrequency, TransactionType

# Accepted from clients; the column itself has no limit
MAX_DESCRIPTION_LENGTH = 1000


class TransactionBase(BaseModel):
    """Fields shared by transaction creation and responses.

    `amount` is in the currency of the source account. `exchange_rate`
    converts it for the destination of a transfer between currencies.
    """

    account_id: uuid.UUID
    destination_account_id: uuid.UUID | None = Field(
        default=None,
        description="Required when type is TRANSFER",
    )
    category_id: uuid.UUID | None = None
    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    exchange_rate: Decimal = Field(
        default=Decimal("1.000000"), gt=0, max_digits=20, decimal_places=10
    )
    type: TransactionType = Field(default=TransactionType.EXPENSE)
    date: datetime
    payee: str | None = Field(default=None, max_length=150)
    description: str | None = None
    receipt_url: str | None = Field(default=None, max_length=500)
    is_cleared: bool = True


class TransactionCreate(TransactionBase, InputModel):
    """Data to record a transaction, with the ids of its tags."""

    date: InputDateTime
    description: str | None = Field(default=None, max_length=MAX_DESCRIPTION_LENGTH)
    tag_ids: list[uuid.UUID] = []


class TransactionUpdate(PartialUpdate):
    """Partial update of a transaction: only the fields sent are changed.

    `tag_ids`, when sent, replaces all the tags; null leaves them as they are.
    """

    nullable_fields = frozenset(
        {
            "destination_account_id",
            "category_id",
            "payee",
            "description",
            "receipt_url",
            "tag_ids",
        }
    )

    account_id: uuid.UUID | None = None
    destination_account_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    exchange_rate: Decimal | None = Field(
        default=None, gt=0, max_digits=20, decimal_places=10
    )
    type: TransactionType | None = None
    date: InputDateTime | None = None
    payee: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=MAX_DESCRIPTION_LENGTH)
    receipt_url: str | None = Field(default=None, max_length=500)
    is_cleared: bool | None = None
    tag_ids: list[uuid.UUID] | None = None


class TransactionTotalsResponse(ConvertedTotals):
    """All the transactions that match some filters, whatever the page shown.

    Transfers are counted, but they are neither income nor expenses. Income and
    expenses dated after today are only in the upcoming totals.
    """

    count: int
    total_income: Decimal
    total_expense: Decimal
    upcoming_income: Decimal
    upcoming_expense: Decimal


class TransactionResponse(TransactionBase):
    """A transaction with its tags."""

    id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    tags: list[TagResponse] = []

    model_config = ConfigDict(from_attributes=True)


class RecurringTransactionBase(BaseModel):
    """Fields shared by recurring transaction creation and responses."""

    account_id: uuid.UUID
    destination_account_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    exchange_rate: Decimal = Field(
        default=Decimal("1.000000"), gt=0, max_digits=20, decimal_places=10
    )
    payee: str | None = Field(default=None, max_length=150)
    description: str | None = None
    type: TransactionType
    frequency: RecurrenceFrequency
    start_date: date
    end_date: date | None = None
    auto_create: bool = Field(
        default=False,
        description=(
            "true: the transaction is created automatically when due; "
            "false: it waits for the user to confirm or skip it"
        ),
    )


class RecurringTransactionCreate(RecurringTransactionBase, InputModel):
    """Data to register a recurring transaction."""

    description: str | None = Field(default=None, max_length=MAX_DESCRIPTION_LENGTH)
    start_date: InputDate
    end_date: InputDate | None = None
    next_execution_date: InputDate | None = Field(
        default=None, description="Defaults to start_date"
    )

    @model_validator(mode="after")
    def check_dates(self) -> "RecurringTransactionCreate":
        """Default `next_execution_date` to `start_date` and check the date order.

        Raises:
            ValueError: if `next_execution_date` or `end_date` is before
                `start_date`, or `next_execution_date` is after `end_date`.
        """
        if self.next_execution_date is None:
            self.next_execution_date = self.start_date
        elif self.next_execution_date < self.start_date:
            raise ValueError("next_execution_date cannot be before start_date")
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("end_date cannot be before start_date")
        if self.end_date is not None and self.next_execution_date > self.end_date:
            raise ValueError("next_execution_date cannot be after end_date")
        return self


class RecurringTransactionUpdate(PartialUpdate):
    """Partial update of a recurring transaction: only the fields sent are changed."""

    nullable_fields = frozenset(
        {
            "destination_account_id",
            "category_id",
            "payee",
            "description",
            "end_date",
        }
    )

    account_id: uuid.UUID | None = None
    destination_account_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    exchange_rate: Decimal | None = Field(
        default=None, gt=0, max_digits=20, decimal_places=10
    )
    payee: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=MAX_DESCRIPTION_LENGTH)
    type: TransactionType | None = None
    frequency: RecurrenceFrequency | None = None
    next_execution_date: InputDate | None = None
    end_date: InputDate | None = None
    auto_create: bool | None = None
    is_active: bool | None = None


class OccurrenceAction(BaseModel):
    """The occurrence that the user confirms or skips."""

    due_date: InputDate = Field(
        description=(
            "next_execution_date as shown to the user: if it has changed since, "
            "the request is refused instead of acting on another occurrence"
        )
    )


class OccurrenceConfirm(OccurrenceAction):
    """The occurrence to record, with what differs from the recurring transaction."""

    amount: Decimal | None = Field(
        default=None,
        gt=0,
        max_digits=14,
        decimal_places=2,
        description="Amount of this occurrence only; by default the usual one",
    )
    transaction_date: InputDate | None = Field(
        default=None, description="Day of the transaction; by default due_date"
    )


class RecurringTransactionResponse(RecurringTransactionBase):
    """A recurring transaction with its next due date."""

    next_execution_date: date
    id: uuid.UUID
    user_id: uuid.UUID
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

