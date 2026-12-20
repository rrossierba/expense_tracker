"""Response schemas of the dashboard analytics."""

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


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


class ConvertedTotals(BaseModel):
    """Amounts of a response are in `base_currency`. Amounts in
    `unconverted_currencies` had no known exchange rate and are left out."""

    base_currency: str
    unconverted_currencies: list[str] = []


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

