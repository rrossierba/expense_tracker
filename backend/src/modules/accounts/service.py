"""Business logic of the financial accounts."""

import uuid
from collections.abc import Sequence
from decimal import Decimal

from sqlalchemy import case, func, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import NotFoundException
from src.core.periods import day_end, user_zone
from src.modules.accounts.models import Account
from src.modules.accounts.schemas import AccountCreate, AccountResponse, AccountUpdate


class AccountService:
    """CRUD of the accounts and computation of their balances.

    Every query is scoped to the owner: accounts of other users are
    reported as not found.
    """

    @staticmethod
    async def build_responses(
        db: AsyncSession,
        accounts: Sequence[Account],
        timezone_name: str,
    ) -> list[AccountResponse]:
        """Build API responses with balances derived from the transaction ledger.

        The balances are those of today in the owner's time zone `timezone_name`:
        transactions dated later do not count yet.
        """
        account_list = list(accounts)
        if not account_list:
            return []

        # Imported lazily to avoid the accounts <-> transactions service cycle.
        from src.modules.transactions.models import Transaction, TransactionType

        account_ids = [account.id for account in account_list]
        user_ids = {account.user_id for account in account_list}
        today_end = day_end(user_zone(timezone_name))

        source_delta = select(
            Transaction.account_id.label("account_id"),
            case(
                (
                    Transaction.type == TransactionType.INCOME,
                    Transaction.amount,
                ),
                (
                    Transaction.type.in_(
                        [TransactionType.EXPENSE, TransactionType.TRANSFER]
                    ),
                    -Transaction.amount,
                ),
                else_=Decimal("0.00"),
            ).label("delta"),
        ).where(
            Transaction.user_id.in_(user_ids),
            Transaction.account_id.in_(account_ids),
            Transaction.date <= today_end,
        )

        # The destination of a transfer receives the amount converted with
        # the transfer's exchange rate (1 between accounts in the same currency)
        transfer_in_delta = select(
            Transaction.destination_account_id.label("account_id"),
            func.round(Transaction.amount * Transaction.exchange_rate, 2).label(
                "delta"
            ),
        ).where(
            Transaction.user_id.in_(user_ids),
            Transaction.type == TransactionType.TRANSFER,
            Transaction.destination_account_id.in_(account_ids),
            Transaction.date <= today_end,
        )

        ledger = union_all(source_delta, transfer_in_delta).subquery()
        balance_stmt = (
            select(
                ledger.c.account_id,
                func.coalesce(func.sum(ledger.c.delta), 0).label("movement_total"),
            )
            .group_by(ledger.c.account_id)
        )
        balance_result = await db.execute(balance_stmt)
        movement_totals = {
            account_id: Decimal(str(movement_total))
            for account_id, movement_total in balance_result.all()
        }

        return [
            AccountResponse.model_validate(account).model_copy(
                update={
                    "current_balance": account.initial_balance
                    + movement_totals.get(account.id, Decimal("0.00"))
                }
            )
            for account in account_list
        ]

    @classmethod
    async def build_response(
        cls,
        db: AsyncSession,
        account: Account,
        timezone_name: str,
    ) -> AccountResponse:
        """Build the API response of one account (see `build_responses`)."""
        return (await cls.build_responses(db, [account], timezone_name))[0]

    @staticmethod
    async def create_account(
        db: AsyncSession,
        user_id: uuid.UUID,
        account_in: AccountCreate,
    ) -> Account:
        """Create an account for `user_id`; the currency code is stored in upper case."""
        account = Account(
            user_id=user_id,
            name=account_in.name,
            type=account_in.type,
            initial_balance=account_in.initial_balance,
            currency=account_in.currency.upper(),
            color=account_in.color,
            icon=account_in.icon,
        )
        db.add(account)
        await db.commit()
        await db.refresh(account)
        return account

    @staticmethod
    async def get_user_accounts(
        db: AsyncSession,
        user_id: uuid.UUID,
        include_archived: bool = False,
    ) -> Sequence[Account]:
        """List the accounts of `user_id` by name, archived ones only if requested."""
        stmt = select(Account).where(Account.user_id == user_id)
        if not include_archived:
            stmt = stmt.where(Account.is_archived.is_(False))
        stmt = stmt.order_by(Account.name.asc())
        result = await db.execute(stmt)
        return result.scalars().all()

    @staticmethod
    async def get_account_by_id(
        db: AsyncSession,
        account_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Account:
        """Return the account `account_id` of `user_id`.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = select(Account).where(
            Account.id == account_id,
            Account.user_id == user_id,
        )
        result = await db.execute(stmt)
        account = result.scalar_one_or_none()
        if not account:
            raise NotFoundException("Account not found")
        return account

    @classmethod
    async def update_account(
        cls,
        db: AsyncSession,
        account_id: uuid.UUID,
        user_id: uuid.UUID,
        account_in: AccountUpdate,
    ) -> Account:
        """Apply the fields set in `account_in` to the account and save it.

        Raises:
            NotFoundException: if the account is not one of the user's.
        """
        account = await cls.get_account_by_id(db, account_id, user_id)
        update_data = account_in.model_dump(exclude_unset=True)

        for field, value in update_data.items():
            setattr(account, field, value)

        await db.commit()
        await db.refresh(account)
        return account

    @classmethod
    async def archive_account(
        cls,
        db: AsyncSession,
        account_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Account:
        """Archive the account instead of deleting it, keeping its transactions.

        Raises:
            NotFoundException: if the account is not one of the user's.
        """
        account = await cls.get_account_by_id(db, account_id, user_id)
        account.is_archived = True
        await db.commit()
        await db.refresh(account)
        return account


account_service = AccountService()

