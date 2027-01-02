"""Business logic of the transactions and recurring transactions, and the
background job that creates the due recurring ones.
"""

import asyncio
import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.core.exceptions import (
    BadRequestException,
    ConflictException,
    NotFoundException,
)
from src.core.periods import local_day, user_zone
from src.modules.accounts.models import Account
from src.modules.accounts.service import account_service
from src.modules.auth.models import User
from src.modules.categories.models import Category, Tag
from src.modules.categories.service import category_service
from src.modules.exchange_rates.service import MoneyTotal, load_rate_book, user_currencies
from src.modules.transactions.models import (
    RecurringTransaction,
    Transaction,
    TransactionType,
)
from src.modules.transactions.recurrence import next_occurrence
from src.modules.transactions.schemas import (
    OccurrenceConfirm,
    RecurringTransactionCreate,
    RecurringTransactionUpdate,
    TransactionCreate,
    TransactionTotalsResponse,
    TransactionUpdate,
)

logger = logging.getLogger(__name__)

RECURRING_INTERVAL_SECONDS = 60 * 60


async def _get_user_tags(
    db: AsyncSession,
    user_id: uuid.UUID,
    tag_ids: list[uuid.UUID],
) -> list[Tag]:
    """Return the requested tags, failing if any is missing or not the user's."""
    unique_ids = set(tag_ids)
    if not unique_ids:
        return []
    tag_stmt = select(Tag).where(Tag.id.in_(unique_ids), Tag.user_id == user_id)
    tags = list((await db.execute(tag_stmt)).scalars().all())
    if len(tags) != len(unique_ids):
        raise NotFoundException("Tag not found")
    return tags


ONE = Decimal("1")


async def _needs_exchange_rate(
    db: AsyncSession,
    user_id: uuid.UUID,
    tx_type: TransactionType,
    account_id: uuid.UUID,
    destination_account_id: uuid.UUID | None,
) -> bool:
    """`exchange_rate` only applies to transfers between accounts in different
    currencies: the destination receives `amount * exchange_rate`."""
    if tx_type != TransactionType.TRANSFER or destination_account_id is None:
        return False
    source = await account_service.get_account_by_id(db, account_id, user_id)
    destination = await account_service.get_account_by_id(
        db, destination_account_id, user_id
    )
    return source.currency != destination.currency


def _rate_not_applicable() -> BadRequestException:
    """Error for an exchange rate other than 1 where none applies."""
    return BadRequestException(
        "exchange_rate must be 1 unless the transaction is a transfer between "
        "accounts in different currencies"
    )


@dataclass(frozen=True)
class TransactionFilters:
    """Which transactions to list or to add up; the filters set are combined.

    `account_id` also matches transfer destinations, `category_id` also matches
    subcategories and `search` looks in payee and description
    (case-insensitive). `uncategorized` leaves out the transfers, which have
    no category by nature.
    """

    start_date: datetime | None = None
    end_date: datetime | None = None
    account_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    uncategorized: bool = False
    tag_id: uuid.UUID | None = None
    tx_type: TransactionType | None = None
    search: str | None = None

    def conditions(self, user_id: uuid.UUID) -> list[ColumnElement[bool]]:
        """SQL conditions of the filters, on the transactions of `user_id`."""
        conditions: list[ColumnElement[bool]] = [Transaction.user_id == user_id]
        if self.start_date:
            conditions.append(Transaction.date >= self.start_date)
        if self.end_date:
            conditions.append(Transaction.date <= self.end_date)
        if self.account_id:
            conditions.append(
                or_(
                    Transaction.account_id == self.account_id,
                    Transaction.destination_account_id == self.account_id,
                )
            )
        if self.category_id:
            conditions.append(
                Transaction.category_id.in_(
                    select(Category.id).where(
                        or_(
                            Category.id == self.category_id,
                            Category.parent_id == self.category_id,
                        )
                    )
                )
            )
        if self.uncategorized:
            conditions.append(Transaction.category_id.is_(None))
            conditions.append(Transaction.type != TransactionType.TRANSFER)
        if self.tag_id:
            conditions.append(Transaction.tags.any(Tag.id == self.tag_id))
        if self.tx_type:
            conditions.append(Transaction.type == self.tx_type)
        if self.search:
            pattern = f"%{self.search}%"
            conditions.append(
                or_(
                    Transaction.description.ilike(pattern),
                    Transaction.payee.ilike(pattern),
                )
            )
        return conditions


class TransactionService:
    """CRUD of the transactions of a user, enforcing the transfer rules."""

    @classmethod
    async def create_transaction(
        cls,
        db: AsyncSession,
        user_id: uuid.UUID,
        tx_in: TransactionCreate,
    ) -> Transaction:
        """Validate and record a transaction for `user_id`.

        Raises:
            NotFoundException: if an account, the category or a tag is not
                visible to the user.
            BadRequestException: if the transfer rules or the exchange rate rule
                are not met.
        """
        # Validate source account exists and belongs to user
        await account_service.get_account_by_id(db, tx_in.account_id, user_id)

        # Validate transfer logic
        if tx_in.type == TransactionType.TRANSFER:
            if not tx_in.destination_account_id:
                raise BadRequestException(
                    "destination_account_id is required for transfers"
                )
            if tx_in.account_id == tx_in.destination_account_id:
                raise BadRequestException(
                    "Source and destination accounts must be different"
                )
            await account_service.get_account_by_id(
                db, tx_in.destination_account_id, user_id
            )
        elif tx_in.destination_account_id:
            raise BadRequestException(
                "destination_account_id is only allowed for transfers"
            )

        if tx_in.exchange_rate != ONE and not await _needs_exchange_rate(
            db, user_id, tx_in.type, tx_in.account_id, tx_in.destination_account_id
        ):
            raise _rate_not_applicable()

        # Validate category if specified
        if tx_in.category_id:
            await category_service.get_category_by_id(
                db, tx_in.category_id, user_id
            )

        tags = await _get_user_tags(db, user_id, tx_in.tag_ids)

        tx = Transaction(
            user_id=user_id,
            account_id=tx_in.account_id,
            destination_account_id=tx_in.destination_account_id,
            category_id=tx_in.category_id,
            amount=tx_in.amount,
            exchange_rate=tx_in.exchange_rate,
            type=tx_in.type,
            date=tx_in.date,
            payee=tx_in.payee,
            description=tx_in.description,
            receipt_url=tx_in.receipt_url,
            is_cleared=tx_in.is_cleared,
            tags=tags,
        )
        db.add(tx)
        await db.commit()
        await db.refresh(tx, attribute_names=["tags"])
        return tx

    @staticmethod
    async def get_transactions(
        db: AsyncSession,
        user_id: uuid.UUID,
        filters: TransactionFilters,
        limit: int = 50,
        offset: int = 0,
    ) -> Sequence[Transaction]:
        """List the transactions of `user_id`, newest first, with their tags."""
        stmt = (
            select(Transaction)
            .options(selectinload(Transaction.tags))
            .where(*filters.conditions(user_id))
            .order_by(Transaction.date.desc(), Transaction.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        result = await db.execute(stmt)
        return result.scalars().all()

    @staticmethod
    async def get_totals(
        db: AsyncSession, user: User, filters: TransactionFilters
    ) -> TransactionTotalsResponse:
        """Count and totals of all the transactions of `user` that match `filters`.

        Income and expenses are converted at the rate of their day, as in the
        analytics. Those dated after today have their own totals.
        """
        day = local_day(Transaction.date, user_zone(user.timezone))
        stmt = (
            select(
                day,
                Transaction.type,
                Account.currency,
                func.count(),
                func.sum(Transaction.amount),
            )
            .join(Account, Account.id == Transaction.account_id)
            .where(*filters.conditions(user.id))
            .group_by(day, Transaction.type, Account.currency)
        )
        rows = (await db.execute(stmt)).all()

        base = user.base_currency
        book = await load_rate_book(
            db,
            user.id,
            await user_currencies(db, user.id) | {base},
            min((row[0] for row in rows), default=None),
        )
        income = MoneyTotal(book, base)
        expense = MoneyTotal(book, base)
        upcoming_income = MoneyTotal(book, base)
        upcoming_expense = MoneyTotal(book, base)
        today = _local_today(user.timezone)
        for on, tx_type, currency, _, amount in rows:
            if tx_type == TransactionType.INCOME:
                target = upcoming_income if on > today else income
            elif tx_type == TransactionType.EXPENSE:
                target = upcoming_expense if on > today else expense
            else:
                continue
            target.add(Decimal(amount), currency, on)
        return TransactionTotalsResponse(
            base_currency=base,
            unconverted_currencies=sorted(
                income.unconverted
                | expense.unconverted
                | upcoming_income.unconverted
                | upcoming_expense.unconverted
            ),
            count=sum(row[3] for row in rows),
            total_income=income.total,
            total_expense=expense.total,
            upcoming_income=upcoming_income.total,
            upcoming_expense=upcoming_expense.total,
        )

    @staticmethod
    async def get_transaction_by_id(
        db: AsyncSession,
        tx_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Transaction:
        """Return the transaction `tx_id` of `user_id`, with its tags.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = (
            select(Transaction)
            .options(selectinload(Transaction.tags))
            .where(Transaction.id == tx_id, Transaction.user_id == user_id)
        )
        result = await db.execute(stmt)
        tx = result.scalar_one_or_none()
        if not tx:
            raise NotFoundException("Transaction not found")
        return tx

    @classmethod
    async def update_transaction(
        cls,
        db: AsyncSession,
        tx_id: uuid.UUID,
        user_id: uuid.UUID,
        tx_in: TransactionUpdate,
    ) -> Transaction:
        """Apply the fields set in `tx_in`, keeping the transaction consistent.

        A transaction that is no longer a transfer loses its destination; a rate
        that no longer applies is reset to 1 (sending one is an error).

        Raises:
            NotFoundException: if the transaction, an account, the category or a
                tag is not visible to the user.
            BadRequestException: if the transfer rules or the exchange rate rule
                are not met.
        """
        tx = await cls.get_transaction_by_id(db, tx_id, user_id)

        if tx_in.account_id:
            await account_service.get_account_by_id(db, tx_in.account_id, user_id)
        if tx_in.destination_account_id:
            await account_service.get_account_by_id(
                db, tx_in.destination_account_id, user_id
            )
        if tx_in.category_id:
            await category_service.get_category_by_id(
                db, tx_in.category_id, user_id
            )

        effective_type = tx_in.type if tx_in.type is not None else tx.type
        effective_account_id = (
            tx_in.account_id if tx_in.account_id is not None else tx.account_id
        )
        effective_destination_id = (
            tx_in.destination_account_id
            if tx_in.destination_account_id is not None
            else tx.destination_account_id
        )

        if effective_type == TransactionType.TRANSFER:
            if not effective_destination_id:
                raise BadRequestException(
                    "destination_account_id is required for transfers"
                )
            if effective_account_id == effective_destination_id:
                raise BadRequestException(
                    "Source and destination accounts must be different"
                )
            await account_service.get_account_by_id(
                db, effective_destination_id, user_id
            )

        update_data = tx_in.model_dump(exclude_unset=True, exclude={"tag_ids"})
        for field, value in update_data.items():
            setattr(tx, field, value)

        if tx_in.tag_ids is not None:
            tx.tags = await _get_user_tags(db, user_id, tx_in.tag_ids)

        # Only transfers have a destination account
        if tx.type != TransactionType.TRANSFER:
            tx.destination_account_id = None

        # Only transfers across currencies have an exchange rate
        if tx.exchange_rate != ONE and not await _needs_exchange_rate(
            db, user_id, tx.type, tx.account_id, tx.destination_account_id
        ):
            if tx_in.exchange_rate is not None:
                raise _rate_not_applicable()
            tx.exchange_rate = ONE

        await db.commit()
        await db.refresh(tx)
        return tx

    @classmethod
    async def delete_transaction(
        cls,
        db: AsyncSession,
        tx_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> None:
        """Delete one of the user's transactions.

        Raises:
            NotFoundException: if the transaction is not one of the user's.
        """
        tx = await cls.get_transaction_by_id(db, tx_id, user_id)
        await db.delete(tx)
        await db.commit()


MAX_CATCH_UP = 400  # occurrences created per item and run, e.g. after a long downtime


async def _validate_movement(
    db: AsyncSession,
    user_id: uuid.UUID,
    tx_type: TransactionType,
    account_id: uuid.UUID,
    destination_account_id: uuid.UUID | None,
    category_id: uuid.UUID | None,
    exchange_rate: Decimal,
) -> None:
    """Same rules as a single transaction: owned accounts and category, a
    destination only (and always) for transfers, a rate only across currencies."""
    await account_service.get_account_by_id(db, account_id, user_id)
    if tx_type == TransactionType.TRANSFER:
        if not destination_account_id:
            raise BadRequestException("destination_account_id is required for transfers")
        if destination_account_id == account_id:
            raise BadRequestException("Source and destination accounts must be different")
        await account_service.get_account_by_id(db, destination_account_id, user_id)
    elif destination_account_id:
        raise BadRequestException("destination_account_id is only allowed for transfers")
    if category_id:
        await category_service.get_category_by_id(db, category_id, user_id)
    if exchange_rate != ONE and not await _needs_exchange_rate(
        db, user_id, tx_type, account_id, destination_account_id
    ):
        raise _rate_not_applicable()


def _local_today(timezone_name: str, now: datetime | None = None) -> date:
    """Today's date in the time zone `timezone_name`."""
    return (now or datetime.now(UTC)).astimezone(user_zone(timezone_name)).date()


def _transaction_for(
    item: RecurringTransaction, on: date, timezone_name: str
) -> Transaction:
    """The transaction of one occurrence, dated at local noon of that day."""
    return Transaction(
        user_id=item.user_id,
        account_id=item.account_id,
        destination_account_id=item.destination_account_id,
        category_id=item.category_id,
        amount=item.amount,
        exchange_rate=item.exchange_rate,
        type=item.type,
        date=datetime.combine(on, time(12, 0), tzinfo=user_zone(timezone_name)),
        payee=item.payee,
        description=item.description,
    )


def _advance(item: RecurringTransaction) -> None:
    """Move `item` to its next occurrence, deactivating it past its end date."""
    item.next_execution_date = next_occurrence(
        item.start_date, item.frequency, item.next_execution_date
    )
    if item.end_date is not None and item.next_execution_date > item.end_date:
        item.is_active = False


class RecurringTransactionService:
    """CRUD of the recurring transactions of a user and handling of their occurrences."""

    @staticmethod
    async def create_recurring(
        db: AsyncSession,
        user_id: uuid.UUID,
        recurring_in: RecurringTransactionCreate,
    ) -> RecurringTransaction:
        """Validate and register a recurring transaction for `user_id`.

        Raises:
            NotFoundException: if an account or the category is not visible.
            BadRequestException: if the transfer or exchange rate rules are not met.
        """
        await _validate_movement(
            db,
            user_id,
            recurring_in.type,
            recurring_in.account_id,
            recurring_in.destination_account_id,
            recurring_in.category_id,
            recurring_in.exchange_rate,
        )
        recurring = RecurringTransaction(
            user_id=user_id,
            **recurring_in.model_dump(),
        )
        db.add(recurring)
        await db.commit()
        await db.refresh(recurring)
        return recurring

    @staticmethod
    async def get_user_recurring(
        db: AsyncSession,
        user_id: uuid.UUID,
    ) -> Sequence[RecurringTransaction]:
        """List the recurring transactions of `user_id` by next due date."""
        stmt = (
            select(RecurringTransaction)
            .where(RecurringTransaction.user_id == user_id)
            .order_by(RecurringTransaction.next_execution_date.asc())
        )
        result = await db.execute(stmt)
        return result.scalars().all()

    @staticmethod
    async def get_by_id(
        db: AsyncSession,
        recurring_id: uuid.UUID,
        user_id: uuid.UUID,
        *,
        for_update: bool = False,
    ) -> RecurringTransaction:
        """Return the recurring transaction `recurring_id` of `user_id`.

        With `for_update` its row stays locked until the end of the transaction.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user_id,
        )
        if for_update:
            stmt = stmt.with_for_update()
        result = await db.execute(stmt)
        item = result.scalar_one_or_none()
        if not item:
            raise NotFoundException("Recurring transaction not found")
        return item

    @classmethod
    async def update_recurring(
        cls,
        db: AsyncSession,
        recurring_id: uuid.UUID,
        user_id: uuid.UUID,
        update_in: RecurringTransactionUpdate,
    ) -> RecurringTransaction:
        """Apply the fields set in `update_in` and validate the result.

        Like a transaction, an item that is no longer a transfer loses its
        destination, and a rate that no longer applies is reset to 1 (sending
        one is an error). A new next date or frequency restarts the occurrences
        from the next date, which becomes the start date. An item with no
        occurrences left before its end date is deactivated, and cannot be
        activated again.

        Raises:
            NotFoundException: if the item, an account or the category is not visible.
            BadRequestException: if the transfer, exchange rate or date rules are
                not met.
        """
        item = await cls.get_by_id(db, recurring_id, user_id)
        old_schedule = (item.next_execution_date, item.frequency)
        update_data = update_in.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(item, field, value)
        # Occurrences are counted from the start date: left as it was, the ones
        # after the next would go back to the old day
        rescheduled = (item.next_execution_date, item.frequency) != old_schedule
        if rescheduled:
            item.start_date = item.next_execution_date
        # Only transfers have a destination; only cross-currency ones a rate
        if item.type != TransactionType.TRANSFER:
            item.destination_account_id = None
        if "exchange_rate" not in update_data and not await _needs_exchange_rate(
            db, user_id, item.type, item.account_id, item.destination_account_id
        ):
            item.exchange_rate = ONE
        await _validate_movement(
            db,
            user_id,
            item.type,
            item.account_id,
            item.destination_account_id,
            item.category_id,
            item.exchange_rate,
        )
        if item.end_date is not None and item.next_execution_date > item.end_date:
            if rescheduled:
                raise BadRequestException("next_execution_date cannot be after end_date")
            if update_data.get("is_active"):
                raise BadRequestException(
                    "Recurring transaction is finished: no occurrences left before end_date"
                )
            item.is_active = False
        await db.commit()
        await db.refresh(item)
        return item

    @classmethod
    async def delete_recurring(
        cls,
        db: AsyncSession,
        recurring_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> None:
        """Delete one of the user's recurring transactions.

        Raises:
            NotFoundException: if the item is not one of the user's.
        """
        item = await cls.get_by_id(db, recurring_id, user_id)
        await db.delete(item)
        await db.commit()

    @classmethod
    async def _due_item(
        cls, db: AsyncSession, recurring_id: uuid.UUID, user: User, due_date: date
    ) -> RecurringTransaction:
        """Lock and return a recurring transaction of `user` whose occurrence of
        `due_date` is the next one and is due.

        Of two requests for the same occurrence the second waits for the first,
        then finds another date. The lock alone would not be enough: with more
        occurrences overdue, the second request would act on the following one.

        Raises:
            NotFoundException: if the item is not one of the user's.
            ConflictException: if `due_date` is no longer the next occurrence.
            BadRequestException: if it is inactive or not due yet in the user's
                time zone.
        """
        item = await cls.get_by_id(db, recurring_id, user.id, for_update=True)
        if item.next_execution_date != due_date:
            raise ConflictException("This occurrence has already been handled or moved")
        if not item.is_active:
            raise BadRequestException("Recurring transaction is not active")
        if item.next_execution_date > _local_today(user.timezone):
            raise BadRequestException("Recurring transaction is not due yet")
        return item

    @classmethod
    async def confirm_occurrence(
        cls,
        db: AsyncSession,
        recurring_id: uuid.UUID,
        user: User,
        confirm_in: OccurrenceConfirm,
    ) -> Transaction:
        """Create the transaction of the occurrence and move to the next.

        The amount and the day in `confirm_in` are only for this transaction.
        """
        item = await cls._due_item(db, recurring_id, user, confirm_in.due_date)
        day = confirm_in.transaction_date or item.next_execution_date
        tx = _transaction_for(item, day, user.timezone)
        if confirm_in.amount is not None:
            tx.amount = confirm_in.amount
        db.add(tx)
        _advance(item)
        await db.commit()
        await db.refresh(tx, attribute_names=["tags"])
        return tx

    @classmethod
    async def skip_occurrence(
        cls, db: AsyncSession, recurring_id: uuid.UUID, user: User, due_date: date
    ) -> RecurringTransaction:
        """Move past the occurrence of `due_date` without creating a transaction."""
        item = await cls._due_item(db, recurring_id, user, due_date)
        _advance(item)
        await db.commit()
        await db.refresh(item)
        return item

    @staticmethod
    async def process_due(db: AsyncSession, now: datetime | None = None) -> int:
        """Create the transactions of every due auto_create item.

        Missed occurrences are caught up (at most MAX_CATCH_UP per item).
        Rows are locked with SKIP LOCKED, so several workers never create the
        same occurrence twice. An item that fails is logged and left as it was,
        without stopping the others. Returns the number of transactions created.
        """
        now = now or datetime.now(UTC)
        # No time zone is more than 14 hours ahead of UTC
        horizon = (now + timedelta(days=1)).date()
        stmt = (
            select(RecurringTransaction, User.timezone)
            .join(User, User.id == RecurringTransaction.user_id)
            .where(
                RecurringTransaction.is_active.is_(True),
                RecurringTransaction.auto_create.is_(True),
                RecurringTransaction.next_execution_date <= horizon,
            )
            .with_for_update(of=RecurringTransaction, skip_locked=True)
        )
        created = 0
        for item, timezone_name in (await db.execute(stmt)).all():
            item_id = item.id  # a rollback expires the item
            today = _local_today(timezone_name, now)
            count = 0
            try:
                async with db.begin_nested():  # flushed at the end of the block
                    while (
                        item.is_active
                        and item.next_execution_date <= today
                        and count < MAX_CATCH_UP
                    ):
                        db.add(
                            _transaction_for(item, item.next_execution_date, timezone_name)
                        )
                        _advance(item)
                        count += 1
            except Exception as exc:
                # Only the type: a database error's text includes the user's data
                logger.error(
                    "Could not process recurring transaction %s: %s",
                    item_id,
                    type(exc).__name__,
                )
                continue
            created += count
        await db.commit()
        return created


async def run_recurring_scheduler() -> None:
    """Background task: create due recurring transactions every hour."""
    from src.core.database import async_session_maker

    while True:
        try:
            async with async_session_maker() as db:
                created = await recurring_service.process_due(db)
            if created:
                logger.info("Created %d recurring transactions", created)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Could not process recurring transactions")
        await asyncio.sleep(RECURRING_INTERVAL_SECONDS)


transaction_service = TransactionService()
recurring_service = RecurringTransactionService()

