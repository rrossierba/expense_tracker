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
from src.modules.transaction_files.texts import (
    AMOUNT,
    CATEGORY,
    CURRENCY,
    DATE,
    EARLIER_TYPE_NAMES,
    EXPENSE,
    FILE_TEXTS,
    INCOME,
    NOTE,
    OTHER_ACCOUNT,
    PAYEE,
    RATE,
    TRANSFER_IN,
    TRANSFER_OUT,
    TYPE,
    FileTexts,
    file_texts,
)
from src.modules.transactions.models import Transaction, TransactionType
from src.modules.transactions.schemas import MAX_DESCRIPTION_LENGTH

ONE = Decimal("1")
MAX_PAYEE_LENGTH = 150

# Type of the transaction, and whether the account of the file is its source
_TYPES = {
    EXPENSE: (TransactionType.EXPENSE, True),
    INCOME: (TransactionType.INCOME, True),
    TRANSFER_OUT: (TransactionType.TRANSFER, True),
    TRANSFER_IN: (TransactionType.TRANSFER, False),
}
# The same by name, in all the languages
_TYPES_BY_NAME = {
    workbook.normalize(name): _TYPES[row_type]
    for texts in FILE_TEXTS.values()
    for row_type, name in texts.types.items()
} | {workbook.normalize(name): _TYPES[row_type] for name, row_type in EARLIER_TYPE_NAMES.items()}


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
        texts: FileTexts,
    ) -> None:
        self._texts = texts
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
        payee = self._collect(errors, self._read_text, row, PAYEE, MAX_PAYEE_LENGTH)
        note = self._collect(errors, self._read_text, row, NOTE, MAX_DESCRIPTION_LENGTH)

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
                for column in (OTHER_ACCOUNT, RATE):
                    if workbook.parse_text(row.values.get(column)):
                        errors.append(
                            self._texts.transfers_only.format(name=self._texts.columns[column])
                        )
        # Unknown until the source is: the other account of a transfer received
        currency = workbook.parse_text(row.values.get(CURRENCY))
        if not errors and currency and currency.upper() != source.currency:
            errors.append(
                self._texts.other_currency.format(account=source.name, currency=source.currency)
            )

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
        when = workbook.parse_date(row.values.get(DATE), self._texts)
        if not MIN_DATE <= when.date() <= MAX_DATE:
            raise workbook.CellError(
                self._texts.date_out_of_range.format(first=MIN_DATE.year, last=MAX_DATE.year)
            )
        return when.replace(tzinfo=self._zone)

    def _read_type(self, row: workbook.SheetRow) -> tuple[TransactionType, bool]:
        text = workbook.parse_text(row.values.get(TYPE))
        if text is None:
            raise workbook.CellError(self._missing(TYPE))
        kind = _TYPES_BY_NAME.get(workbook.normalize(text))
        if kind is None:
            names = ", ".join(self._texts.types.values())
            raise workbook.CellError(self._texts.invalid_type.format(types=names))
        return kind

    def _missing(self, column: str) -> str:
        return self._texts.missing.format(name=self._texts.columns[column])

    def _read_amount(self, row: workbook.SheetRow) -> Decimal:
        return workbook.parse_number(
            row.values.get(AMOUNT),
            AMOUNT,
            decimals=2,
            max_digits=14,
            texts=self._texts,
        )

    def _read_text(self, row: workbook.SheetRow, column: str, max_length: int) -> str | None:
        text = workbook.parse_text(row.values.get(column))
        if text is not None and len(text) > max_length:
            raise workbook.CellError(
                self._texts.too_long.format(name=self._texts.columns[column], max=max_length)
            )
        return text

    def _read_other_account(self, row: workbook.SheetRow) -> Account:
        name = workbook.parse_text(row.values.get(OTHER_ACCOUNT))
        if name is None:
            raise workbook.CellError(self._missing(OTHER_ACCOUNT))
        column = self._texts.columns[OTHER_ACCOUNT]
        found = self._accounts.get(workbook.normalize(name), [])
        others = [item for item in found if item.id != self._account.id]
        if found and not others:
            raise workbook.CellError(self._texts.same_account.format(name=column))
        active = [item for item in others if not item.is_archived] or others
        if not active:
            raise workbook.CellError(
                self._texts.unknown_account.format(name=column, account=name[:100])
            )
        if len(active) > 1:
            raise workbook.CellError(
                self._texts.ambiguous_account.format(name=column, account=name[:100])
            )
        return active[0]

    def _read_rate(
        self, row: workbook.SheetRow, source: Account, destination: Account
    ) -> Decimal:
        value = row.values.get(RATE)
        if source.currency == destination.currency:
            if workbook.parse_text(value) is None:
                return ONE
            rate = workbook.parse_number(
                value, RATE, decimals=10, max_digits=20, texts=self._texts
            )
            if rate != ONE:
                raise workbook.CellError(
                    self._texts.same_currency.format(name=self._texts.columns[RATE])
                )
            return rate
        return workbook.parse_number(
                value, RATE, decimals=10, max_digits=20, texts=self._texts
            )

    def _read_category(
        self, row: workbook.SheetRow, tx_type: TransactionType, warnings: list[str]
    ) -> uuid.UUID | None:
        """Category of the row; if it is not found, a warning and no category."""
        name = workbook.parse_text(row.values.get(CATEGORY))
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
        message = self._texts.ambiguous_category if active else self._texts.unknown_category
        warnings.append(message.format(category=name[:100]))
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
        texts = file_texts(user.language)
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
                row_type = INCOME if tx.type == TransactionType.INCOME else EXPENSE
            elif tx.account_id == account.id:
                row_type, other_id = TRANSFER_OUT, tx.destination_account_id
            else:
                row_type, other_id = TRANSFER_IN, tx.account_id
            other = accounts_by_id.get(other_id) if other_id else None
            rows.append(
                {
                    DATE: tx.date.astimezone(zone).replace(tzinfo=None, microsecond=0),
                    TYPE: texts.types[row_type],
                    AMOUNT: tx.amount,
                    # The amount is in the currency of the source account
                    CURRENCY: accounts_by_id[tx.account_id].currency,
                    PAYEE: tx.payee,
                    NOTE: tx.description,
                    CATEGORY: paths.get(tx.category_id) if tx.category_id else None,
                    OTHER_ACCOUNT: other.name if other else None,
                    RATE: tx.exchange_rate if tx.exchange_rate != ONE else None,
                }
            )
        return await asyncio.to_thread(
            workbook.write_workbook, rows, *cls._choices(account, accounts, categories), texts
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
            workbook.write_workbook,
            [],
            *cls._choices(account, accounts, categories),
            file_texts(user.language),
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
        texts = file_texts(user.language)
        try:
            sheet = await asyncio.to_thread(workbook.read_workbook, content, texts)
        except workbook.WorkbookError as exc:
            raise BadRequestException(str(exc)) from None
        accounts, categories = await cls._load_names(db, user.id)
        zone = user_zone(user.timezone)
        reader = _RowReader(account, accounts, categories, zone, texts)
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
