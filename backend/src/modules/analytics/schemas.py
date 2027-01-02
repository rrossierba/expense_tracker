"""Response schemas of the dashboard analytics."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field

from src.core.schemas import ConvertedTotals
from src.modules.transactions.models import TransactionType


class MonthlyTrend(BaseModel):
    """Income and expense totals of one calendar month."""

    year: int
    month: int
    total_income: Decimal = Decimal("0.00")
    total_expense: Decimal = Decimal("0.00")
    net: Decimal = Decimal("0.00")


class CategoryBreakdown(BaseModel):
    """Expense total of one category and its share of the period's expenses.

    `category_id` is null for expenses without a category.
    """

    category_id: uuid.UUID | None
    category_name: str
    total: Decimal
    percentage: float


class AccountBalance(BaseModel):
    """Balance of one account, in its own currency and in the base currency."""

    account_id: uuid.UUID
    account_name: str
    currency: str
    initial_balance: Decimal
    current_balance: Decimal
    current_balance_base: Decimal | None = Field(
        default=None,
        description="current_balance in the user's base currency; null if no rate is known",
    )


class DashboardSummaryResponse(ConvertedTotals):
    """Totals of a period and current balances of the accounts."""

    period_start: datetime
    period_end: datetime
    total_income: Decimal = Decimal("0.00")
    total_expense: Decimal = Decimal("0.00")
    net_balance: Decimal = Decimal("0.00")
    net_worth: Decimal = Decimal("0.00")
    account_balances: list[AccountBalance] = []


class CategoryBreakdownResponse(ConvertedTotals):
    """Expenses of a period per category, largest first."""

    period_start: datetime
    period_end: datetime
    total_expense: Decimal = Decimal("0.00")
    breakdown: list[CategoryBreakdown] = []


class MonthlyTrendResponse(ConvertedTotals):
    """Monthly income and expense totals, oldest month first."""

    months: int = Field(description="Number of months included in the trend")
    data: list[MonthlyTrend] = []


class DailyFlow(BaseModel):
    """Income and expenses recorded on one local day, up to today."""

    date: date
    income: Decimal = Decimal("0.00")
    expense: Decimal = Decimal("0.00")


class UpcomingOccurrence(BaseModel):
    """An occurrence of a recurring transaction not recorded yet, or a
    transaction recorded with a date after today."""

    recurring_id: uuid.UUID | None = Field(
        description="null for a transaction already recorded"
    )
    due_date: date
    expected_date: date = Field(
        description="due_date, or today if the occurrence is overdue"
    )
    type: TransactionType
    amount: Decimal = Field(description="Always positive, in the base currency")
    payee: str | None
    description: str | None


class DailyFlowResponse(ConvertedTotals):
    """The current month day by day, with what is still expected."""

    today: date = Field(description="Current date in the user's time zone")
    days: list[DailyFlow] = Field(description="Every day of the month, in order")
    upcoming: list[UpcomingOccurrence] = Field(
        description="What is left in the month, by expected date"
    )
    total_income: Decimal
    total_expense: Decimal
    upcoming_income: Decimal
    upcoming_expense: Decimal
    projected_net: Decimal = Field(
        description="Net of the month, upcoming amounts included"
    )
