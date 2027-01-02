"""Business logic of the budgets and savings goals."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import BadRequestException, NotFoundException
from src.core.periods import day_end, local_day, month_bounds, user_zone, year_bounds
from src.modules.accounts.models import Account
from src.modules.auth.models import User
from src.modules.budgets.models import Budget, BudgetPeriod, SavingsGoal
from src.modules.budgets.schemas import (
    BudgetCreate,
    BudgetResponse,
    BudgetUpdate,
    SavingsGoalCreate,
    SavingsGoalDepositWithdraw,
    SavingsGoalResponse,
    SavingsGoalUpdate,
)
from src.modules.categories.models import Category
from src.modules.categories.service import category_service
from src.modules.exchange_rates.service import (
    CENT,
    MoneyTotal,
    load_rate_book,
    user_currencies,
)
from src.modules.transactions.models import Transaction, TransactionType

MAX_AMOUNT = Decimal("999999999999.99")  # largest value of a Numeric(14, 2) column


async def convert_planned_amounts(
    db: AsyncSession, user_id: uuid.UUID, source: str, target: str
) -> None:
    """Convert the user's budgets and savings goals from `source` into `target`.

    Their amounts are in the base currency, so they change with it, at today's
    rate. The caller commits, together with the new base currency.

    Raises:
        BadRequestException: if there is something to convert and the rate is
            unknown, or if an amount would be too large to store.
    """
    budgets = (
        await db.execute(select(Budget).where(Budget.user_id == user_id).with_for_update())
    ).scalars().all()
    goals = (
        await db.execute(
            select(SavingsGoal).where(SavingsGoal.user_id == user_id).with_for_update()
        )
    ).scalars().all()
    if not budgets and not goals:
        return

    book = await load_rate_book(db, user_id, {source, target})
    today = datetime.now(UTC).date()

    def convert(amount: Decimal) -> Decimal:
        converted = book.convert(amount, source, target, today)
        if converted is None:
            raise BadRequestException(
                "No exchange rate to convert budgets and savings goals into the new currency"
            )
        if converted > MAX_AMOUNT:
            raise BadRequestException(
                "A budget or savings goal would be too large in the new currency"
            )
        return converted

    # Limits and targets must stay above zero, also in a much stronger currency
    for budget in budgets:
        budget.amount_limit = max(convert(budget.amount_limit), CENT)
    for goal in goals:
        goal.target_amount = max(convert(goal.target_amount), CENT)
        goal.current_amount = convert(goal.current_amount)


def _period_bounds(period: BudgetPeriod, user: User) -> tuple[datetime, datetime]:
    """Bounds of the current budget period in the user's time zone."""
    tz = user_zone(user.timezone)
    if period == BudgetPeriod.MONTHLY:
        return month_bounds(tz)
    return year_bounds(tz)


async def _compute_spent(
    db: AsyncSession, user: User, budgets: Sequence[Budget]
) -> dict[uuid.UUID, Decimal]:
    """Expenses of the current period of each budget, in the base currency.

    Each expense is converted at the rate of its day. Those dated after today do
    not count yet.

    A budget on a category also counts its subcategories; a budget without a
    category counts all expenses. One query per budget period (at most two),
    whatever the number of budgets.
    """
    if not budgets:
        return {}
    base = user.base_currency
    tz = user_zone(user.timezone)
    bounds = {period: _period_bounds(period, user) for period in {b.period for b in budgets}}
    book = await load_rate_book(
        db,
        user.id,
        await user_currencies(db, user.id) | {base},
        min(start for start, _ in bounds.values()).astimezone(tz).date(),
    )
    day = local_day(Transaction.date, tz)
    today_end = day_end(tz)
    spent: dict[uuid.UUID, Decimal] = {}

    for period, (start, end) in bounds.items():
        stmt = (
            select(
                Transaction.category_id,
                Category.parent_id,
                day,
                Account.currency,
                func.sum(Transaction.amount),
            )
            .join(Account, Account.id == Transaction.account_id)
            .outerjoin(Category, Category.id == Transaction.category_id)
            .where(
                Transaction.user_id == user.id,
                Transaction.type == TransactionType.EXPENSE,
                Transaction.date >= start,
                Transaction.date <= min(end, today_end),
            )
            .group_by(Transaction.category_id, Category.parent_id, day, Account.currency)
        )
        rows = (await db.execute(stmt)).all()

        for budget in budgets:
            if budget.period != period:
                continue
            total = MoneyTotal(book, base)
            for category_id, parent_id, on, currency, amount in rows:
                if budget.category_id is None or budget.category_id in (
                    category_id,
                    parent_id,
                ):
                    total.add(Decimal(amount), currency, on)
            spent[budget.id] = total.total
    return spent


def _build_budget_response(
    budget: Budget,
    spent: Decimal,
) -> BudgetResponse:
    """API response of `budget` given the amount `spent` in its current period."""
    remaining = max(budget.amount_limit - spent, Decimal("0.00"))
    usage_pct = float((spent / budget.amount_limit) * 100) if budget.amount_limit else 0.0
    response = BudgetResponse.model_validate(budget)
    response.spent_amount = spent
    response.remaining_amount = remaining
    response.usage_percentage = round(min(usage_pct, 100.0), 2)
    return response


class BudgetService:
    """CRUD of the budgets of a user, with the spending of their period."""

    @staticmethod
    async def create_budget(
        db: AsyncSession,
        user: User,
        budget_in: BudgetCreate,
    ) -> BudgetResponse:
        """Create a budget for `user` and return it with its current spending.

        Raises:
            NotFoundException: if the category is not visible to the user.
        """
        if budget_in.category_id:
            await category_service.get_category_by_id(
                db, budget_in.category_id, user.id
            )
        budget = Budget(
            user_id=user.id,
            category_id=budget_in.category_id,
            amount_limit=budget_in.amount_limit,
            period=budget_in.period,
            notify_threshold=budget_in.notify_threshold,
        )
        db.add(budget)
        await db.commit()
        await db.refresh(budget)

        spent = await _compute_spent(db, user, [budget])
        return _build_budget_response(budget, spent[budget.id])

    @staticmethod
    async def get_user_budgets(
        db: AsyncSession,
        user: User,
    ) -> list[BudgetResponse]:
        """List the budgets of `user` with their current spending."""
        stmt = select(Budget).where(Budget.user_id == user.id)
        budgets = (await db.execute(stmt)).scalars().all()
        spent = await _compute_spent(db, user, budgets)
        return [_build_budget_response(budget, spent[budget.id]) for budget in budgets]

    @staticmethod
    async def get_budget_by_id(
        db: AsyncSession,
        budget_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Budget:
        """Return the budget `budget_id` of `user_id`.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = select(Budget).where(
            Budget.id == budget_id,
            Budget.user_id == user_id,
        )
        result = await db.execute(stmt)
        budget = result.scalar_one_or_none()
        if not budget:
            raise NotFoundException("Budget not found")
        return budget

    @classmethod
    async def update_budget(
        cls,
        db: AsyncSession,
        budget_id: uuid.UUID,
        user: User,
        budget_in: BudgetUpdate,
    ) -> BudgetResponse:
        """Apply the fields set in `budget_in` and return the budget with its spending.

        Raises:
            NotFoundException: if the budget is not one of the user's.
        """
        budget = await cls.get_budget_by_id(db, budget_id, user.id)
        update_data = budget_in.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(budget, field, value)
        await db.commit()
        await db.refresh(budget)

        spent = await _compute_spent(db, user, [budget])
        return _build_budget_response(budget, spent[budget.id])

    @classmethod
    async def delete_budget(
        cls,
        db: AsyncSession,
        budget_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> None:
        """Delete one of the user's budgets.

        Raises:
            NotFoundException: if the budget is not one of the user's.
        """
        budget = await cls.get_budget_by_id(db, budget_id, user_id)
        await db.delete(budget)
        await db.commit()


def _build_goal_response(goal: SavingsGoal) -> SavingsGoalResponse:
    """API response of `goal`, with its progress percentage."""
    pct = float((goal.current_amount / goal.target_amount) * 100) if goal.target_amount else 0.0
    response = SavingsGoalResponse.model_validate(goal)
    response.progress_percentage = round(min(pct, 100.0), 2)
    return response


class SavingsGoalService:
    """CRUD of the savings goals of a user, plus deposits and withdrawals."""

    @staticmethod
    async def create_goal(
        db: AsyncSession,
        user_id: uuid.UUID,
        goal_in: SavingsGoalCreate,
    ) -> SavingsGoalResponse:
        """Create a savings goal for `user_id`."""
        goal = SavingsGoal(
            user_id=user_id,
            name=goal_in.name,
            target_amount=goal_in.target_amount,
            icon=goal_in.icon,
            color=goal_in.color,
        )
        db.add(goal)
        await db.commit()
        await db.refresh(goal)
        return _build_goal_response(goal)

    @staticmethod
    async def get_user_goals(
        db: AsyncSession,
        user_id: uuid.UUID,
    ) -> list[SavingsGoalResponse]:
        """List the savings goals of `user_id`."""
        stmt = select(SavingsGoal).where(SavingsGoal.user_id == user_id)
        result = await db.execute(stmt)
        return [_build_goal_response(g) for g in result.scalars().all()]

    @staticmethod
    async def get_goal_by_id(
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> SavingsGoal:
        """Return the savings goal `goal_id` of `user_id`.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = select(SavingsGoal).where(
            SavingsGoal.id == goal_id,
            SavingsGoal.user_id == user_id,
        )
        result = await db.execute(stmt)
        goal = result.scalar_one_or_none()
        if not goal:
            raise NotFoundException("Savings goal not found")
        return goal

    @classmethod
    async def update_goal(
        cls,
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
        goal_in: SavingsGoalUpdate,
    ) -> SavingsGoalResponse:
        """Apply the fields set in `goal_in` to one of the user's goals.

        Raises:
            NotFoundException: if the goal is not one of the user's.
        """
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
        update_data = goal_in.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(goal, field, value)
        await db.commit()
        await db.refresh(goal)
        return _build_goal_response(goal)

    @classmethod
    async def deposit(
        cls,
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: SavingsGoalDepositWithdraw,
    ) -> SavingsGoalResponse:
        """Add `payload.amount` to the goal; mark it completed once the target is reached.

        Raises:
            NotFoundException: if the goal is not one of the user's.
            BadRequestException: if the total would be too large to store.
        """
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
        if goal.current_amount + payload.amount > MAX_AMOUNT:
            raise BadRequestException("The savings goal balance would be too large")
        goal.current_amount += payload.amount
        if goal.current_amount >= goal.target_amount:
            goal.is_completed = True
        await db.commit()
        await db.refresh(goal)
        return _build_goal_response(goal)

    @classmethod
    async def withdraw(
        cls,
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: SavingsGoalDepositWithdraw,
    ) -> SavingsGoalResponse:
        """Take `payload.amount` out of the goal and clear its completed flag.

        Raises:
            NotFoundException: if the goal is not one of the user's.
            BadRequestException: if the amount exceeds the goal's current amount.
        """
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
        if payload.amount > goal.current_amount:
            raise BadRequestException(
                "Withdrawal amount exceeds current savings goal balance"
            )
        goal.current_amount -= payload.amount
        goal.is_completed = False
        await db.commit()
        await db.refresh(goal)
        return _build_goal_response(goal)

    @classmethod
    async def delete_goal(
        cls,
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> None:
        """Delete one of the user's savings goals.

        Raises:
            NotFoundException: if the goal is not one of the user's.
        """
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
        await db.delete(goal)
        await db.commit()


budget_service = BudgetService()
savings_goal_service = SavingsGoalService()

