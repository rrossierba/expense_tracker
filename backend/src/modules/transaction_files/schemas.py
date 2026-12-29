"""Request and response schemas of the Excel import."""

import enum
import uuid
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from src.core.periods import InputDateTime
from src.core.schemas import InputModel
from src.modules.transaction_files.workbook import MAX_ROWS
from src.modules.transactions.models import TransactionType
from src.modules.transactions.schemas import MAX_DESCRIPTION_LENGTH


class ImportedTransaction(InputModel):
    """A transaction read from a file: the preview returns it, the import takes it back."""

    # Fields that the import would ignore are refused
    model_config = ConfigDict(extra="forbid")

    account_id: uuid.UUID
    destination_account_id: uuid.UUID | None
    category_id: uuid.UUID | None
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    exchange_rate: Decimal = Field(gt=0, max_digits=20, decimal_places=10)
    type: TransactionType
    date: InputDateTime
    payee: str | None = Field(max_length=150)
    description: str | None = Field(max_length=MAX_DESCRIPTION_LENGTH)


class ImportRowStatus(str, enum.Enum):
    """What the preview found about a row."""

    NEW = "NEW"
    DUPLICATE = "DUPLICATE"  # probably already recorded; the user can still import it
    ERROR = "ERROR"  # cannot be imported


class ImportRow(BaseModel):
    """A row of the file. `transaction` is null only when there are errors."""

    row: int = Field(description="Row number in the sheet, as Excel shows it")
    status: ImportRowStatus
    transaction: ImportedTransaction | None
    errors: list[str]
    warnings: list[str]


class ImportPreview(BaseModel):
    """The rows of a file, with nothing recorded yet."""

    rows: list[ImportRow]
    ignored_columns: list[str]


class TransactionImport(BaseModel):
    """Transactions to record, chosen among the ones of the preview."""

    transactions: list[ImportedTransaction] = Field(min_length=1, max_length=MAX_ROWS)


class ImportResult(BaseModel):
    """Outcome of an import."""

    created: int
