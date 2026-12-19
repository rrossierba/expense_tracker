import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class MonthlyTrend(BaseModel):
    year: int
    month: int
    total_income: Decimal = Decimal("0.00")
    total_expense: Decimal = Decimal("0.00")
    net: Decimal = Decimal("0.00")


class CategoryBreakdown(BaseModel):
    category_id: uuid.UUID | None
    category_name: str
    total: Decimal
    percentage: float


class AccountBalance(BaseModel):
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
    period_start: datetime
    period_end: datetime
    total_income: Decimal = Decimal("0.00")
    total_expense: Decimal = Decimal("0.00")
    net_balance: Decimal = Decimal("0.00")
    net_worth: Decimal = Decimal("0.00")
    account_balances: list[AccountBalance] = []


class CategoryBreakdownResponse(ConvertedTotals):
    period_start: datetime
    period_end: datetime
    total_expense: Decimal = Decimal("0.00")
    breakdown: list[CategoryBreakdown] = []


class MonthlyTrendResponse(ConvertedTotals):
    months: int = Field(description="Number of months included in the trend")
    data: list[MonthlyTrend] = []

