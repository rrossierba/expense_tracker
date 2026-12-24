"""Request and response schemas of the budgets and savings goals."""

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from src.core.schemas import InputModel, PartialUpdate
from src.modules.budgets.models import BudgetPeriod


class BudgetBase(BaseModel):
    """Fields shared by budget creation and responses."""

    category_id: uuid.UUID | None = Field(
        default=None,
        description="Target category (NULL means global budget for all expenses)",
    )
    amount_limit: Decimal = Field(
        ...,
        gt=0,
        max_digits=14,
        decimal_places=2,
        description="Limit in the user's base currency",
    )
    period: BudgetPeriod = Field(default=BudgetPeriod.MONTHLY)
    notify_threshold: int = Field(
        default=80,
        ge=1,
        le=100,
        description="Percentage of budget used at which to trigger a warning (1-100)",
    )


class BudgetCreate(BudgetBase):
    """Data to create a budget."""

    pass


class BudgetUpdate(PartialUpdate):
    """Partial update of a budget: only the fields sent are changed.

    The category cannot be changed.
    """

    amount_limit: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    period: BudgetPeriod | None = None
    notify_threshold: int | None = Field(default=None, ge=1, le=100)


class BudgetResponse(BudgetBase):
    """A budget with the spending of its current period, in the base currency.

    `usage_percentage` is capped at 100 and `remaining_amount` at zero.
    """

    id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    # Computed at response time by service
    spent_amount: Decimal = Decimal("0.00")
    remaining_amount: Decimal = Decimal("0.00")
    usage_percentage: float = 0.0

    model_config = ConfigDict(from_attributes=True)


class SavingsGoalBase(BaseModel):
    """Fields shared by savings goal creation and responses."""

    name: str = Field(..., min_length=1, max_length=100)
    target_amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)
    icon: str | None = Field(default=None, max_length=50)
    color: str | None = Field(default=None, max_length=30)


class SavingsGoalCreate(SavingsGoalBase, InputModel):
    """Data to create a savings goal."""

    pass


class SavingsGoalUpdate(PartialUpdate):
    """Partial update of a savings goal: only the fields sent are changed."""

    nullable_fields = frozenset({"icon", "color"})

    name: str | None = Field(default=None, min_length=1, max_length=100)
    target_amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    icon: str | None = Field(default=None, max_length=50)
    color: str | None = Field(default=None, max_length=30)
    is_completed: bool | None = None


class SavingsGoalDepositWithdraw(BaseModel):
    """Amount to add to or take from a savings goal."""

    amount: Decimal = Field(..., gt=0, max_digits=14, decimal_places=2)


class SavingsGoalResponse(SavingsGoalBase):
    """A savings goal with its progress towards the target (capped at 100%)."""

    id: uuid.UUID
    user_id: uuid.UUID
    current_amount: Decimal
    is_completed: bool
    progress_percentage: float = 0.0
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

