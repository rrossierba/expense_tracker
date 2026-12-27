"""Dashboard analytics.

All amounts are converted into the user's base currency (see
src/modules/exchange_rates/service.py). Income and expenses of a period are
converted at the rate of the period's last day (or today, if earlier); balances
at today's rate. Periods follow the user's time zone. Expenses in a
subcategory count towards its parent category. Every endpoint runs a fixed
number of queries, whatever the amount of data.
"""

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.core.periods import month_bounds, user_zone
from src.modules.accounts.models import Account
from src.modules.accounts.service import account_service
from src.modules.analytics.schemas import (
    AccountBalance,
    CategoryBreakdown,
    CategoryBreakdownResponse,
    DailyFlow,
    DailyFlowResponse,
    DashboardSummaryResponse,
    MonthlyTrend,
    MonthlyTrendResponse,
    UpcomingOccurrence,
)
from src.modules.auth.models import User
from src.modules.categories.models import Category
from src.modules.exchange_rates.service import (
    MoneyTotal,
    load_rate_book,
    user_currencies,
)
from src.modules.transactions.models import (
    RecurringTransaction,
    Transaction,
    TransactionType,
)
from src.modules.transactions.recurrence import occurrences_between

FLOWS = (TransactionType.INCOME, TransactionType.EXPENSE)


def _today() -> date:
    """Today's date in UTC."""
    return datetime.now(UTC).date()


def _rate_day(period_end: datetime, user: User) -> date:
    """Day whose rates convert a period: its last local day, at most today."""
    local_end = period_end.astimezone(user_zone(user.timezone)).date()
    return min(local_end, _today())


def _resolve_period(
    user: User, start_date: datetime | None, end_date: datetime | None
) -> tuple[datetime, datetime]:
    """The requested period, or the user's current local month if either bound is missing."""
    if start_date and end_date:
        return start_date, end_date
    return month_bounds(user_zone(user.timezone))


class AnalyticsService:
    """Computes the dashboard figures (see the module docstring)."""

    @staticmethod
    async def get_dashboard_summary(
        db: AsyncSession,
        user: User,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
    ) -> DashboardSummaryResponse:
        """Period income and expenses, account balances and net worth of `user`.

        Currencies without a known rate are left out of the totals and listed in
        `unconverted_currencies`.
        """
        start_date, end_date = _resolve_period(user, start_date, end_date)
        base = user.base_currency
        book = await load_rate_book(
            db, user.id, await user_currencies(db, user.id) | {base}
        )

        # Income and expenses of the period, per type and account currency
        totals_stmt = (
            select(Transaction.type, Account.currency, func.sum(Transaction.amount))
            .join(Account, Account.id == Transaction.account_id)
            .where(
                Transaction.user_id == user.id,
                Transaction.type.in_(FLOWS),
                Transaction.date >= start_date,
                Transaction.date <= end_date,
            )
            .group_by(Transaction.type, Account.currency)
        )
        rate_day = _rate_day(end_date, user)
        income = MoneyTotal(book, base, rate_day)
        expense = MoneyTotal(book, base, rate_day)
        for tx_type, currency, total in (await db.execute(totals_stmt)).all():
            target = income if tx_type == TransactionType.INCOME else expense
            target.add(Decimal(total), currency)

        # Current balances, converted at today's rate
        accounts = (
            (
                await db.execute(
                    select(Account).where(
                        Account.user_id == user.id,
                        Account.is_archived.is_(False),
                    )
                )
            )
            .scalars()
            .all()
        )
        net_worth = MoneyTotal(book, base, _today())
        account_balances = [
            AccountBalance(
                account_id=account.id,
                account_name=account.name,
                currency=account.currency,
                initial_balance=account.initial_balance,
                current_balance=account.current_balance,
                current_balance_base=net_worth.add(
                    account.current_balance, account.currency
                ),
            )
            for account in await account_service.build_responses(db, accounts)
        ]

        return DashboardSummaryResponse(
            base_currency=base,
            unconverted_currencies=sorted(
                income.unconverted | expense.unconverted | net_worth.unconverted
            ),
            period_start=start_date,
            period_end=end_date,
            total_income=income.total,
            total_expense=expense.total,
            net_balance=income.total - expense.total,
            net_worth=net_worth.total,
            account_balances=account_balances,
        )

    @staticmethod
    async def get_category_breakdown(
        db: AsyncSession,
        user: User,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
    ) -> CategoryBreakdownResponse:
        """Expenses of the period per top-level category, sorted by total."""
        start_date, end_date = _resolve_period(user, start_date, end_date)
        base = user.base_currency
        book = await load_rate_book(
            db, user.id, await user_currencies(db, user.id) | {base}
        )

        # Subcategories are rolled up into their top-level category
        category = aliased(Category)
        root = aliased(Category)
        stmt = (
            select(root.id, root.name, Account.currency, func.sum(Transaction.amount))
            .join(Account, Account.id == Transaction.account_id)
            .outerjoin(category, category.id == Transaction.category_id)
            .outerjoin(root, root.id == func.coalesce(category.parent_id, category.id))
            .where(
                Transaction.user_id == user.id,
                Transaction.type == TransactionType.EXPENSE,
                Transaction.date >= start_date,
                Transaction.date <= end_date,
            )
            .group_by(root.id, root.name, Account.currency)
        )

        rate_day = _rate_day(end_date, user)
        grand_total = MoneyTotal(book, base, rate_day)
        per_category: dict[uuid.UUID | None, Decimal] = defaultdict(Decimal)
        names: dict[uuid.UUID | None, str] = {}
        for category_id, name, currency, total in (await db.execute(stmt)).all():
            converted = grand_total.add(Decimal(total), currency)
            names[category_id] = name or "Uncategorized"
            if converted is not None:
                per_category[category_id] += converted

        breakdown = [
            CategoryBreakdown(
                category_id=category_id,
                category_name=names[category_id],
                total=amount,
                percentage=round(float(amount / grand_total.total * 100), 2)
                if grand_total.total
                else 0.0,
            )
            for category_id, amount in per_category.items()
        ]
        breakdown.sort(key=lambda item: item.total, reverse=True)

        return CategoryBreakdownResponse(
            base_currency=base,
            unconverted_currencies=sorted(grand_total.unconverted),
            period_start=start_date,
            period_end=end_date,
            total_expense=grand_total.total,
            breakdown=breakdown,
        )

    @staticmethod
    async def get_monthly_trend(
        db: AsyncSession,
        user: User,
        months: int = 6,
    ) -> MonthlyTrendResponse:
        """Income, expense and net of the last `months` local calendar months."""
        tz = user_zone(user.timezone)
        base = user.base_currency
        book = await load_rate_book(
            db, user.id, await user_currencies(db, user.id) | {base}
        )
        month_list = [month_bounds(tz, months_ago=i) for i in range(months - 1, -1, -1)]

        # One query for all months, grouped by the local calendar month
        local_month = func.date_trunc(
            "month", func.timezone(tz.key, Transaction.date)
        ).label("local_month")
        stmt = (
            select(
                local_month,
                Transaction.type,
                Account.currency,
                func.sum(Transaction.amount),
            )
            .join(Account, Account.id == Transaction.account_id)
            .where(
                Transaction.user_id == user.id,
                Transaction.type.in_(FLOWS),
                Transaction.date >= month_list[0][0],
                Transaction.date <= month_list[-1][1],
            )
            .group_by(local_month, Transaction.type, Account.currency)
        )
        rows: dict[tuple[int, int], list] = defaultdict(list)
        for month_start, tx_type, currency, total in (await db.execute(stmt)).all():
            rows[(month_start.year, month_start.month)].append(
                (tx_type, currency, Decimal(total))
            )

        unconverted: set[str] = set()
        trend_data: list[MonthlyTrend] = []
        for period_start, period_end in month_list:
            local_start = period_start.astimezone(tz)
            key = (local_start.year, local_start.month)
            rate_day = _rate_day(period_end, user)
            income = MoneyTotal(book, base, rate_day)
            expense = MoneyTotal(book, base, rate_day)
            for tx_type, currency, total in rows.get(key, []):
                target = income if tx_type == TransactionType.INCOME else expense
                target.add(total, currency)
            unconverted |= income.unconverted | expense.unconverted
            trend_data.append(
                MonthlyTrend(
                    year=key[0],
                    month=key[1],
                    total_income=income.total,
                    total_expense=expense.total,
                    net=income.total - expense.total,
                )
            )

        return MonthlyTrendResponse(
            base_currency=base,
            unconverted_currencies=sorted(unconverted),
            months=months,
            data=trend_data,
        )

    @staticmethod
    async def get_daily_flow(
        db: AsyncSession, user: User, now: datetime | None = None
    ) -> DailyFlowResponse:
        """Income and expenses of each day of the current local month, and the
        occurrences of recurring transactions still to be recorded in it.

        An overdue occurrence is expected today. Those due before this month are
        left out: once confirmed they are dated in their own month. Transfers are
        left out as in every total.
        """
        tz = user_zone(user.timezone)
        now = now or datetime.now(UTC)
        today = now.astimezone(tz).date()
        period_start, period_end = month_bounds(tz, now)
        first_day = period_start.astimezone(tz).date()
        last_day = period_end.astimezone(tz).date()
        base = user.base_currency
        rate_day = _rate_day(period_end, user)
        book = await load_rate_book(
            db, user.id, await user_currencies(db, user.id) | {base}
        )

        local_day = cast(func.timezone(tz.key, Transaction.date), Date).label(
            "local_day"
        )
        flows_stmt = (
            select(
                local_day,
                Transaction.type,
                Account.currency,
                func.sum(Transaction.amount),
            )
            .join(Account, Account.id == Transaction.account_id)
            .where(
                Transaction.user_id == user.id,
                Transaction.type.in_(FLOWS),
                Transaction.date >= period_start,
                Transaction.date <= period_end,
            )
            .group_by(local_day, Transaction.type, Account.currency)
        )
        days = {
            day: DailyFlow(date=day)
            for day in (
                first_day + timedelta(days=i)
                for i in range((last_day - first_day).days + 1)
            )
        }
        # Converted once per currency, not as a sum of rounded days, so the
        # totals are the same as in the summary
        per_currency: dict[tuple[TransactionType, str], Decimal] = defaultdict(Decimal)
        for day, tx_type, currency, total in (await db.execute(flows_stmt)).all():
            per_currency[(tx_type, currency)] += total
            converted = book.convert(total, currency, base, rate_day)
            if converted is None:
                continue
            if tx_type == TransactionType.INCOME:
                days[day].income += converted
            else:
                days[day].expense += converted
        income = MoneyTotal(book, base, rate_day)
        expense = MoneyTotal(book, base, rate_day)
        for (tx_type, currency), total in per_currency.items():
            target = income if tx_type == TransactionType.INCOME else expense
            target.add(total, currency)

        recurring_stmt = (
            select(RecurringTransaction, Account.currency)
            .join(Account, Account.id == RecurringTransaction.account_id)
            .where(
                RecurringTransaction.user_id == user.id,
                RecurringTransaction.is_active.is_(True),
                RecurringTransaction.type.in_(FLOWS),
                RecurringTransaction.next_execution_date <= last_day,
            )
        )
        upcoming_income = MoneyTotal(book, base, rate_day)
        upcoming_expense = MoneyTotal(book, base, rate_day)
        upcoming: list[UpcomingOccurrence] = []
        for item, currency in (await db.execute(recurring_stmt)).all():
            target = (
                upcoming_income
                if item.type == TransactionType.INCOME
                else upcoming_expense
            )
            for due_date in occurrences_between(
                item.start_date,
                item.frequency,
                item.next_execution_date,
                first_day,
                min(last_day, item.end_date or last_day),
            ):
                converted = target.add(item.amount, currency)
                if converted is None:
                    continue
                upcoming.append(
                    UpcomingOccurrence(
                        recurring_id=item.id,
                        due_date=due_date,
                        expected_date=max(due_date, today),
                        type=item.type,
                        amount=converted,
                        payee=item.payee,
                        description=item.description,
                    )
                )
        upcoming.sort(key=lambda o: (o.expected_date, o.due_date, o.recurring_id))

        return DailyFlowResponse(
            base_currency=base,
            unconverted_currencies=sorted(
                income.unconverted
                | expense.unconverted
                | upcoming_income.unconverted
                | upcoming_expense.unconverted
            ),
            today=today,
            days=list(days.values()),
            upcoming=upcoming,
            total_income=income.total,
            total_expense=expense.total,
            upcoming_income=upcoming_income.total,
            upcoming_expense=upcoming_expense.total,
            projected_net=income.total
            - expense.total
            + upcoming_income.total
            - upcoming_expense.total,
        )


analytics_service = AnalyticsService()
