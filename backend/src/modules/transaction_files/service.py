"""Business logic of the Excel export and import of the transactions."""

import asyncio
import uuid
from collections import Counter, defaultdict
from collections.abc import Hashable, Iterable, Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import BadRequestException, NotFoundException
from src.core.periods import MAX_DATE, MIN_DATE, user_zone
from src.modules.accounts.models import Account
from src.modules.accounts.service import account_service
from src.modules.auth.models import User
from src.modules.categories.models import Category
from src.modules.categories.service import category_service
from src.modules.transaction_files import workbook
from src.modules.transaction_files.schemas import (
    ImportedTransaction,
    ImportPreview,
    ImportRow,
    ImportRowStatus,
)
from src.modules.transactions.models import Transaction, TransactionType
from src.modules.transactions.schemas import MAX_DESCRIPTION_LENGTH

ONE = Decimal("1")
MAX_PAYEE_LENGTH = 150

# Type of the transaction, and whether the account of the file is its source
_TYPES = {
    workbook.normalize(workbook.EXPENSE_LABEL): (TransactionType.EXPENSE, True),
    workbook.normalize(workbook.INCOME_LABEL): (TransactionType.INCOME, True),
    workbook.normalize(workbook.TRANSFER_OUT_LABEL): (TransactionType.TRANSFER, True),
    workbook.normalize(workbook.TRANSFER_IN_LABEL): (TransactionType.TRANSFER, False),
}


def _category_paths(categories: Iterable[Category]) -> dict[uuid.UUID, str]:
    """Name of each category in the files: a subcategory is "Parent > Name"."""
    by_id = {category.id: category for category in categories}
    paths = {}
    for category in by_id.values():
        parent = by_id.get(category.parent_id) if category.parent_id else None
        paths[category.id] = f"{parent.name} > {category.name}" if parent else category.name
    return paths


def _duplicate_key(
    transaction: Transaction | ImportedTransaction, zone: ZoneInfo
) -> Hashable:
    """What two transactions share when they are probably the same one."""
    return (
        transaction.type,
        transaction.account_id,
        transaction.destination_account_id,
        transaction.amount,
        transaction.date.astimezone(zone).date(),
        workbook.normalize(transaction.payee or ""),
    )


class _RowReader:
    """Turns the rows of a file into transactions of `account`."""

    def __init__(
        self,
        account: Account,
        accounts: Sequence[Account],
        categories: Sequence[Category],
        zone: ZoneInfo,
    ) -> None:
        self._account = account
        self._zone = zone
        self._accounts: defaultdict[str, list[Account]] = defaultdict(list)
        for item in accounts:
            self._accounts[workbook.normalize(item.name)].append(item)
        # Both "Parent > Name" and the name alone
        self._categories: defaultdict[str, list[Category]] = defaultdict(list)
        paths = _category_paths(categories)
        for category in categories:
            for name in {
                workbook.normalize(paths[category.id]),
                workbook.normalize(category.name),
            }:
                self._categories[name].append(category)

    def read(self, row: workbook.SheetRow) -> ImportRow:
        """The transaction of a row, or all the errors found in it."""
        errors: list[str] = []
        warnings: list[str] = []

        when = self._collect(errors, self._read_date, row)
        kind = self._collect(errors, self._read_type, row)
        amount = self._collect(errors, self._read_amount, row)
        payee = self._collect(errors, self._read_text, row, workbook.PAYEE, MAX_PAYEE_LENGTH)
        note = self._collect(errors, self._read_text, row, workbook.NOTE, MAX_DESCRIPTION_LENGTH)

        source, destination, rate = self._account, None, ONE
        category_id = None
        if kind is not None:
            tx_type, is_source = kind
            if tx_type == TransactionType.TRANSFER:
                other = self._collect(errors, self._read_other_account, row)
                if other is not None:
                    source, destination = (
                        (self._account, other) if is_source else (other, self._account)
                    )
                    rate = self._collect(errors, self._read_rate, row, source, destination) or ONE
            else:
                category_id = self._read_category(row, tx_type, warnings)
                for column in (workbook.OTHER_ACCOUNT, workbook.RATE):
                    if workbook.parse_text(row.values.get(column)):
                        errors.append(f"{column}: solo per i trasferimenti")
        # Unknown until the source is: the other account of a transfer received
        currency = workbook.parse_text(row.values.get(workbook.CURRENCY))
        if not errors and currency and currency.upper() != source.currency:
            errors.append(f"Valuta diversa da quella del conto “{source.name}” ({source.currency})")

        if errors or when is None or kind is None or amount is None:
            return ImportRow(
                row=row.number,
                status=ImportRowStatus.ERROR,
                transaction=None,
                errors=errors,
                warnings=[],
            )
        return ImportRow(
            row=row.number,
            status=ImportRowStatus.NEW,
            transaction=ImportedTransaction(
                account_id=source.id,
                destination_account_id=destination.id if destination else None,
                category_id=category_id,
                amount=amount,
                exchange_rate=rate,
                type=kind[0],
                date=when,
                payee=payee,
                description=note,
            ),
            errors=[],
            warnings=warnings,
        )

    @staticmethod
    def _collect(errors: list[str], read: Any, *args: Any) -> Any:
        """Result of `read(*args)`; an invalid cell adds its error and gives None."""
        try:
            return read(*args)
        except workbook.CellError as exc:
            errors.append(str(exc))
            return None

    def _read_date(self, row: workbook.SheetRow) -> datetime:
        when = workbook.parse_date(row.values.get(workbook.DATE))
        if not MIN_DATE <= when.date() <= MAX_DATE:
            raise workbook.CellError(f"Data fuori dal periodo {MIN_DATE.year}-{MAX_DATE.year}")
        return when.replace(tzinfo=self._zone)

    @staticmethod
    def _read_type(row: workbook.SheetRow) -> tuple[TransactionType, bool]:
        text = workbook.parse_text(row.values.get(workbook.TYPE))
        if text is None:
            raise workbook.CellError("Tipo mancante")
        kind = _TYPES.get(workbook.normalize(text))
        if kind is None:
            raise workbook.CellError(f"Tipo non valido: usa {', '.join(workbook.TYPE_LABELS)}")
        return kind

    @staticmethod
    def _read_amount(row: workbook.SheetRow) -> Decimal:
        return workbook.parse_number(
            row.values.get(workbook.AMOUNT), workbook.AMOUNT, decimals=2, max_digits=14
        )

    @staticmethod
    def _read_text(row: workbook.SheetRow, column: str, max_length: int) -> str | None:
        text = workbook.parse_text(row.values.get(column))
        if text is not None and len(text) > max_length:
            raise workbook.CellError(f"{column} più lungo di {max_length} caratteri")
        return text

    def _read_other_account(self, row: workbook.SheetRow) -> Account:
        name = workbook.parse_text(row.values.get(workbook.OTHER_ACCOUNT))
        if name is None:
            raise workbook.CellError(f"{workbook.OTHER_ACCOUNT} mancante")
        found = self._accounts.get(workbook.normalize(name), [])
        others = [item for item in found if item.id != self._account.id]
        if found and not others:
            raise workbook.CellError(f"{workbook.OTHER_ACCOUNT}: è lo stesso conto del file")
        active = [item for item in others if not item.is_archived] or others
        if not active:
            raise workbook.CellError(f"{workbook.OTHER_ACCOUNT}: “{name[:100]}” non esiste")
        if len(active) > 1:
            raise workbook.CellError(
                f"{workbook.OTHER_ACCOUNT}: più conti si chiamano “{name[:100]}”"
            )
        return active[0]

    @staticmethod
    def _read_rate(row: workbook.SheetRow, source: Account, destination: Account) -> Decimal:
        value = row.values.get(workbook.RATE)
        if source.currency == destination.currency:
            if workbook.parse_text(value) is None:
                return ONE
            rate = workbook.parse_number(value, workbook.RATE, decimals=10, max_digits=20)
            if rate != ONE:
                raise workbook.CellError(f"{workbook.RATE}: i due conti hanno la stessa valuta")
            return rate
        return workbook.parse_number(value, workbook.RATE, decimals=10, max_digits=20)

    def _read_category(
        self, row: workbook.SheetRow, tx_type: TransactionType, warnings: list[str]
    ) -> uuid.UUID | None:
        """Category of the row; if it is not found, a warning and no category."""
        name = workbook.parse_text(row.values.get(workbook.CATEGORY))
        if name is None:
            return None
        found = [
            category
            for category in self._categories.get(workbook.normalize(name), [])
            if category.type.value == tx_type.value
        ]
        active = [category for category in found if not category.is_archived] or found
        if len(active) == 1:
            return active[0].id
        reason = "più categorie con questo nome" if active else "non trovata"
        warnings.append(f"Categoria “{name[:100]}”: {reason}, il movimento sarà senza categoria")
        return None


class TransactionFileService:
    """Excel export and import of the transactions of one account."""

    @staticmethod
    async def _load_names(
        db: AsyncSession, user_id: uuid.UUID
    ) -> tuple[Sequence[Account], Sequence[Category]]:
        """Accounts and categories visible to the user, archived ones included."""
        accounts = await account_service.get_user_accounts(db, user_id, include_archived=True)
        categories = await category_service.get_categories(db, user_id, include_archived=True)
        return accounts, categories

    @staticmethod
    def _choices(
        account: Account, accounts: Sequence[Account], categories: Sequence[Category]
    ) -> tuple[list[str], list[str]]:
        """Names of the categories and of the other accounts to offer in the file."""
        paths = _category_paths(categories)
        return (
            sorted({paths[item.id] for item in categories if not item.is_archived}),
            sorted({a.name for a in accounts if not a.is_archived and a.id != account.id}),
        )

    @classmethod
    async def export(cls, db: AsyncSession, user: User, account_id: uuid.UUID) -> bytes:
        """An .xlsx file with all the transactions of the account, oldest first.

        Raises:
            NotFoundException: if the account is not one of the user's.
        """
        account = await account_service.get_account_by_id(db, account_id, user.id)
        accounts, categories = await cls._load_names(db, user.id)
        accounts_by_id = {item.id: item for item in accounts}
        paths = _category_paths(categories)
        zone = user_zone(user.timezone)
        stmt = (
            select(Transaction)
            .where(
                Transaction.user_id == user.id,
                or_(
                    Transaction.account_id == account.id,
                    Transaction.destination_account_id == account.id,
                ),
            )
            .order_by(Transaction.date, Transaction.created_at, Transaction.id)
        )
        rows = []
        for tx in (await db.execute(stmt)).scalars():
            other_id = None
            if tx.type != TransactionType.TRANSFER:
                label = (
                    workbook.INCOME_LABEL
                    if tx.type == TransactionType.INCOME
                    else workbook.EXPENSE_LABEL
                )
            elif tx.account_id == account.id:
                label, other_id = workbook.TRANSFER_OUT_LABEL, tx.destination_account_id
            else:
                label, other_id = workbook.TRANSFER_IN_LABEL, tx.account_id
            other = accounts_by_id.get(other_id) if other_id else None
            rows.append(
                {
                    workbook.DATE: tx.date.astimezone(zone).replace(tzinfo=None, microsecond=0),
                    workbook.TYPE: label,
                    workbook.AMOUNT: tx.amount,
                    # The amount is in the currency of the source account
                    workbook.CURRENCY: accounts_by_id[tx.account_id].currency,
                    workbook.PAYEE: tx.payee,
                    workbook.NOTE: tx.description,
                    workbook.CATEGORY: paths.get(tx.category_id) if tx.category_id else None,
                    workbook.OTHER_ACCOUNT: other.name if other else None,
                    workbook.RATE: tx.exchange_rate if tx.exchange_rate != ONE else None,
                }
            )
        return await asyncio.to_thread(
            workbook.write_workbook, rows, *cls._choices(account, accounts, categories)
        )

    @classmethod
    async def template(cls, db: AsyncSession, user: User, account_id: uuid.UUID) -> bytes:
        """An .xlsx file with the columns of the import and no rows.

        Raises:
            NotFoundException: if the account is not one of the user's.
        """
        account = await account_service.get_account_by_id(db, account_id, user.id)
        accounts, categories = await cls._load_names(db, user.id)
        return await asyncio.to_thread(
            workbook.write_workbook, [], *cls._choices(account, accounts, categories)
        )

    @classmethod
    async def preview(
        cls, db: AsyncSession, user: User, account_id: uuid.UUID, content: bytes
    ) -> ImportPreview:
        """Read a file without recording anything.

        Raises:
            NotFoundException: if the account is not one of the user's.
            BadRequestException: if the file cannot be read.
        """
        account = await account_service.get_account_by_id(db, account_id, user.id)
        try:
            sheet = await asyncio.to_thread(workbook.read_workbook, content)
        except workbook.WorkbookError as exc:
            raise BadRequestException(str(exc)) from None
        accounts, categories = await cls._load_names(db, user.id)
        zone = user_zone(user.timezone)
        reader = _RowReader(account, accounts, categories, zone)
        rows = [reader.read(row) for row in sheet.rows]
        await cls._mark_duplicates(db, user.id, account.id, rows, zone)
        return ImportPreview(rows=rows, ignored_columns=sheet.ignored_columns)

    @staticmethod
    async def _mark_duplicates(
        db: AsyncSession,
        user_id: uuid.UUID,
        account_id: uuid.UUID,
        rows: list[ImportRow],
        zone: ZoneInfo,
    ) -> None:
        """Mark the rows that match a transaction already recorded.

        Each transaction matches one row only: of two equal purchases in the
        file, with one already recorded, the second is new.
        """
        dates = [row.transaction.date for row in rows if row.transaction]
        if not dates:
            return
        stmt = select(Transaction).where(
            Transaction.user_id == user_id,
            or_(
                Transaction.account_id == account_id,
                Transaction.destination_account_id == account_id,
            ),
            # Whole days: the time of day is not compared
            Transaction.date >= min(dates) - timedelta(days=1),
            Transaction.date <= max(dates) + timedelta(days=1),
        )
        recorded = Counter(
            _duplicate_key(tx, zone) for tx in (await db.execute(stmt)).scalars()
        )
        for row in rows:
            if row.transaction is None:
                continue
            key = _duplicate_key(row.transaction, zone)
            if recorded[key] > 0:
                recorded[key] -= 1
                row.status = ImportRowStatus.DUPLICATE

    @classmethod
    async def import_transactions(
        cls,
        db: AsyncSession,
        user_id: uuid.UUID,
        account_id: uuid.UUID,
        transactions: Sequence[ImportedTransaction],
    ) -> int:
        """Record all the transactions, or none if one is not valid.

        The rules are the ones of a single transaction, checked on data
        loaded once.

        Raises:
            NotFoundException: if an account or a category is not visible to the user.
            BadRequestException: if a transaction is of another account, or the
                transfer or exchange rate rules are not met.
        """
        await account_service.get_account_by_id(db, account_id, user_id)
        accounts, categories = await cls._load_names(db, user_id)
        accounts_by_id = {item.id: item for item in accounts}
        category_ids = {item.id for item in categories}
        for tx in transactions:
            cls._check(tx, account_id, accounts_by_id, category_ids)

        # The lists sort by date and creation: by default all these would have
        # the same creation time, and an order that changes between pages
        created_at = datetime.now(UTC)
        db.add_all(
            Transaction(
                user_id=user_id,
                created_at=created_at + timedelta(microseconds=index),
                **tx.model_dump(),
            )
            for index, tx in enumerate(transactions)
        )
        await db.commit()
        return len(transactions)

    @staticmethod
    def _check(
        tx: ImportedTransaction,
        account_id: uuid.UUID,
        accounts: dict[uuid.UUID, Account],
        category_ids: set[uuid.UUID],
    ) -> None:
        """Check one transaction of `import_transactions`, which lists the errors."""
        if account_id not in (tx.account_id, tx.destination_account_id):
            raise BadRequestException("Every transaction must be of the account")
        source = accounts.get(tx.account_id)
        if source is None:
            raise NotFoundException("Account not found")
        destination = None
        if tx.type == TransactionType.TRANSFER:
            if tx.destination_account_id is None:
                raise BadRequestException("destination_account_id is required for transfers")
            if tx.destination_account_id == tx.account_id:
                raise BadRequestException("Source and destination accounts must be different")
            destination = accounts.get(tx.destination_account_id)
            if destination is None:
                raise NotFoundException("Account not found")
        elif tx.destination_account_id is not None:
            raise BadRequestException("destination_account_id is only allowed for transfers")
        if tx.exchange_rate != ONE and (
            destination is None or destination.currency == source.currency
        ):
            raise BadRequestException(
                "exchange_rate must be 1 unless the transaction is a transfer between "
                "accounts in different currencies"
            )
        if tx.category_id is not None and tx.category_id not in category_ids:
            raise NotFoundException("Category not found")


transaction_file_service = TransactionFileService()
