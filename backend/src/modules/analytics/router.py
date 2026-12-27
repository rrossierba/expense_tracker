"""API routes of the dashboard analytics (`/analytics`)."""

from fastapi import APIRouter, Query

from src.core.dependencies import CurrentUser, DBSession
from src.core.periods import InputDateTime
from src.modules.analytics.schemas import (
    CategoryBreakdownResponse,
    DailyFlowResponse,
    DashboardSummaryResponse,
    MonthlyTrendResponse,
)
from src.modules.analytics.service import analytics_service

router = APIRouter(prefix="/analytics", tags=["Analytics & Dashboard"])


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    summary="Dashboard summary: income, expenses, net balance and net worth",
)
async def get_dashboard_summary(
    current_user: CurrentUser,
    db: DBSession,
    start_date: InputDateTime | None = Query(
        default=None,
        description="Period start (defaults to first day of current month)",
    ),
    end_date: InputDateTime | None = Query(
        default=None,
        description="Period end (defaults to last day of current month)",
    ),
) -> DashboardSummaryResponse:
    """Income, expenses and net balance of a period, plus the current balance
    of every account and the net worth, all in the user's base currency.

    Without both dates the period is the current month in the user's time zone.
    """
    return await analytics_service.get_dashboard_summary(
        db=db,
        user=current_user,
        start_date=start_date,
        end_date=end_date,
    )


@router.get(
    "/categories",
    response_model=CategoryBreakdownResponse,
    summary="Expense breakdown by category for pie/donut chart",
)
async def get_category_breakdown(
    current_user: CurrentUser,
    db: DBSession,
    start_date: InputDateTime | None = Query(default=None),
    end_date: InputDateTime | None = Query(default=None),
) -> CategoryBreakdownResponse:
    """Expenses of a period per top-level category, in the user's base currency.

    Subcategories count towards their parent; expenses without a category
    are grouped as "Uncategorized". Without both dates the period is the
    current month in the user's time zone.
    """
    return await analytics_service.get_category_breakdown(
        db=db,
        user=current_user,
        start_date=start_date,
        end_date=end_date,
    )


@router.get(
    "/trends",
    response_model=MonthlyTrendResponse,
    summary="Monthly income vs expense trend for bar chart",
)
async def get_monthly_trend(
    current_user: CurrentUser,
    db: DBSession,
    months: int = Query(
        default=6,
        ge=1,
        le=24,
        description="Number of past months to include in the trend",
    ),
) -> MonthlyTrendResponse:
    """Income and expenses of each of the last `months` calendar months,
    including the current one, in the user's base currency.
    """
    return await analytics_service.get_monthly_trend(
        db=db,
        user=current_user,
        months=months,
    )


@router.get(
    "/daily",
    response_model=DailyFlowResponse,
    summary="Current month day by day, with the upcoming recurring transactions",
)
async def get_daily_flow(current_user: CurrentUser, db: DBSession) -> DailyFlowResponse:
    """Income and expenses of each day of the current month in the user's time
    zone, the recurring transactions still expected in it and the resulting net,
    all in the user's base currency.
    """
    return await analytics_service.get_daily_flow(db=db, user=current_user)
