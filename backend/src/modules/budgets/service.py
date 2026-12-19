import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import BadRequestException, NotFoundException
from src.core.periods import month_bounds, user_zone, year_bounds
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
    MoneyTotal,
    load_rate_book,
    user_currencies,
)
from src.modules.transactions.models import Transaction, TransactionType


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

    A budget on a category also counts its subcategories; a budget without a
    category counts all expenses. One query per budget period (at most two),
    whatever the number of budgets.
    """
    if not budgets:
        return {}
    base = user.base_currency
    book = await load_rate_book(db, user.id, await user_currencies(db, user.id) | {base})
    spent: dict[uuid.UUID, Decimal] = {}

    for period in {budget.period for budget in budgets}:
        start, end = _period_bounds(period, user)
        stmt = (
            select(
                Transaction.category_id,
                Category.parent_id,
                Account.currency,
                func.sum(Transaction.amount),
            )
            .join(Account, Account.id == Transaction.account_id)
            .outerjoin(Category, Category.id == Transaction.category_id)
            .where(
                Transaction.user_id == user.id,
                Transaction.type == TransactionType.EXPENSE,
                Transaction.date >= start,
                Transaction.date <= end,
            )
            .group_by(Transaction.category_id, Category.parent_id, Account.currency)
        )
        rows = (await db.execute(stmt)).all()
        rate_day = min(end.astimezone(user_zone(user.timezone)).date(), datetime.now(UTC).date())

        for budget in budgets:
            if budget.period != period:
                continue
            total = MoneyTotal(book, base, rate_day)
            for category_id, parent_id, currency, amount in rows:
                if budget.category_id is None or budget.category_id in (
                    category_id,
                    parent_id,
                ):
                    total.add(Decimal(amount), currency)
            spent[budget.id] = total.total
    return spent


def _build_budget_response(
    budget: Budget,
    spent: Decimal,
) -> BudgetResponse:
    remaining = max(budget.amount_limit - spent, Decimal("0.00"))
    usage_pct = float((spent / budget.amount_limit) * 100) if budget.amount_limit else 0.0
    response = BudgetResponse.model_validate(budget)
    response.spent_amount = spent
    response.remaining_amount = remaining
    response.usage_percentage = round(min(usage_pct, 100.0), 2)
    return response


class BudgetService:
    @staticmethod
    async def create_budget(
        db: AsyncSession,
        user: User,
        budget_in: BudgetCreate,
    ) -> BudgetResponse:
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
        budget = await cls.get_budget_by_id(db, budget_id, user_id)
        await db.delete(budget)
        await db.commit()


def _build_goal_response(goal: SavingsGoal) -> SavingsGoalResponse:
    pct = float((goal.current_amount / goal.target_amount) * 100) if goal.target_amount else 0.0
    response = SavingsGoalResponse.model_validate(goal)
    response.progress_percentage = round(min(pct, 100.0), 2)
    return response


class SavingsGoalService:
    @staticmethod
    async def create_goal(
        db: AsyncSession,
        user_id: uuid.UUID,
        goal_in: SavingsGoalCreate,
    ) -> SavingsGoalResponse:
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
        stmt = select(SavingsGoal).where(SavingsGoal.user_id == user_id)
        result = await db.execute(stmt)
        return [_build_goal_response(g) for g in result.scalars().all()]

    @staticmethod
    async def get_goal_by_id(
        db: AsyncSession,
        goal_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> SavingsGoal:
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
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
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
        goal = await cls.get_goal_by_id(db, goal_id, user_id)
        await db.delete(goal)
        await db.commit()


budget_service = BudgetService()
savings_goal_service = SavingsGoalService()

