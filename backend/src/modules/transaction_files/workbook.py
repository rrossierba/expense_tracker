"""Reading and writing of the Excel files, without access to the database.

Columns, values and messages are in Italian, like the user interface: the
user reads them in the file and in the preview of the import.
"""

import io
import re
import zipfile
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.worksheet import Worksheet

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

MAX_FILE_BYTES = 2 * 1024 * 1024
# An .xlsx is a zip: a small file can expand to gigabytes
MAX_UNCOMPRESSED_BYTES = 30 * 1024 * 1024
MAX_ROWS = 5000

DATE = "Data"
TYPE = "Tipo"
AMOUNT = "Importo"
CURRENCY = "Valuta"
PAYEE = "Esercente"
NOTE = "Nota"
CATEGORY = "Categoria"
OTHER_ACCOUNT = "Altro conto"
RATE = "Cambio"

COLUMN_WIDTHS = {
    DATE: 18,
    TYPE: 24,
    AMOUNT: 14,
    CURRENCY: 9,
    PAYEE: 30,
    NOTE: 40,
    CATEGORY: 28,
    OTHER_ACCOUNT: 24,
    RATE: 14,
}
COLUMNS = tuple(COLUMN_WIDTHS)
REQUIRED_COLUMNS = (DATE, TYPE, AMOUNT)
# Columns read by position: enough to find ours even among others
MAX_COLUMNS = 50

EXPENSE_LABEL = "Uscita"
INCOME_LABEL = "Entrata"
TRANSFER_OUT_LABEL = "Trasferimento inviato"
TRANSFER_IN_LABEL = "Trasferimento ricevuto"
TYPE_LABELS = (EXPENSE_LABEL, INCOME_LABEL, TRANSFER_OUT_LABEL, TRANSFER_IN_LABEL)

NUMBER_FORMATS = {DATE: "dd/mm/yyyy hh:mm", AMOUNT: "#,##0.00", RATE: "0.##########"}


class WorkbookError(ValueError):
    """The file cannot be read at all; the message is for the user."""


class CellError(ValueError):
    """The value of a cell is not valid; the message is for the user."""


@dataclass(frozen=True)
class SheetRow:
    """A row with at least one value, by column name."""

    number: int
    values: dict[str, Any]


@dataclass(frozen=True)
class SheetContent:
    """The rows of a sheet and the headers that are not among `COLUMNS`."""

    rows: list[SheetRow]
    ignored_columns: list[str]


def normalize(text: str) -> str:
    """`text` ready to compare names: no case, single spaces."""
    return " ".join(text.split()).casefold()


# ------------------------------------------------------------------------------
# Writing
# ------------------------------------------------------------------------------
def _write(cell: Cell, value: Any) -> None:
    """Set the value of a cell; a text starting with "=" stays a text."""
    if isinstance(value, str):
        cell.value = ILLEGAL_CHARACTERS_RE.sub("", value)
        # openpyxl would write it as a formula, run by whoever opens the file
        cell.data_type = "s"
    else:
        cell.value = value


def _add_choices(
    sheet: Worksheet, choices_sheet: Worksheet, column: str, choices: Sequence[str]
) -> None:
    """Offer `choices` in a drop-down list on the cells of `column`.

    The values are in a sheet of their own: a list written in the rule is
    limited to 255 characters. Other values are allowed, and checked on import.
    """
    if not choices:
        return
    index = choices_sheet.max_column + 1 if choices_sheet["A1"].value else 1
    for row, value in enumerate((column, *choices), start=1):
        _write(choices_sheet.cell(row=row, column=index), value)
    letter = get_column_letter(index)
    validation = DataValidation(
        type="list",
        formula1=f"'{choices_sheet.title}'!${letter}$2:${letter}${len(choices) + 1}",
        allow_blank=True,
        showErrorMessage=False,
    )
    target = get_column_letter(COLUMNS.index(column) + 1)
    validation.add(f"{target}2:{target}{MAX_ROWS + 1}")
    sheet.add_data_validation(validation)


def write_workbook(
    rows: Iterable[dict[str, Any]], categories: Sequence[str], accounts: Sequence[str]
) -> bytes:
    """An .xlsx file with `rows`, given by column name.

    `categories` and `accounts` are offered as choices in their columns.
    """
    book = Workbook()
    sheet = book.worksheets[0]
    sheet.title = "Movimenti"
    for index, (name, width) in enumerate(COLUMN_WIDTHS.items(), start=1):
        header = sheet.cell(row=1, column=index, value=name)
        header.font = Font(bold=True)
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.freeze_panes = "A2"

    for number, row in enumerate(rows, start=2):
        for index, name in enumerate(COLUMNS, start=1):
            value = row.get(name)
            if value is None:
                continue
            cell = sheet.cell(row=number, column=index)
            _write(cell, value)
            if name in NUMBER_FORMATS:
                cell.number_format = NUMBER_FORMATS[name]

    choices_sheet = book.create_sheet("Valori")
    _add_choices(sheet, choices_sheet, TYPE, TYPE_LABELS)
    _add_choices(sheet, choices_sheet, CATEGORY, categories)
    _add_choices(sheet, choices_sheet, OTHER_ACCOUNT, accounts)

    output = io.BytesIO()
    book.save(output)
    return output.getvalue()


# ------------------------------------------------------------------------------
# Reading
# ------------------------------------------------------------------------------
def _check_size(content: bytes) -> None:
    """Refuse a file that expands too much, before reading it.

    The declared sizes can be trusted: `zipfile` never extracts more than them.

    Raises:
        WorkbookError: if the contents are too large.
    """
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        if sum(item.file_size for item in archive.infolist()) > MAX_UNCOMPRESSED_BYTES:
            raise WorkbookError("Il file è troppo grande.")


def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _read_header(cells: Sequence[Any]) -> tuple[dict[int, str], list[str]]:
    """Position of each known column, and the other headers.

    Raises:
        WorkbookError: if a column is repeated or a required one is missing.
    """
    known = {normalize(name): name for name in COLUMNS}
    positions: dict[int, str] = {}
    ignored: list[str] = []
    for index, cell in enumerate(cells):
        if _is_blank(cell):
            continue
        name = known.get(normalize(str(cell)))
        if name is None:
            ignored.append(str(cell).strip()[:100])
        elif name in positions.values():
            raise WorkbookError(f"La colonna “{name}” compare più di una volta.")
        else:
            positions[index] = name
    missing = [name for name in REQUIRED_COLUMNS if name not in positions.values()]
    if missing:
        raise WorkbookError(
            f"Colonne mancanti: {', '.join(missing)}. Usa il modello o un file esportato dall'app."
        )
    return positions, ignored


def _read_rows(content: bytes) -> SheetContent:
    """Read the first sheet; see `read_workbook`."""
    book = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    header: tuple[dict[int, str], list[str]] | None = None
    rows: list[SheetRow] = []
    try:
        sheet = book.worksheets[0]
        for number, cells in enumerate(
            sheet.iter_rows(max_col=MAX_COLUMNS, values_only=True), start=1
        ):
            if all(_is_blank(cell) for cell in cells):
                continue
            if header is None:
                header = _read_header(cells)
                continue
            values = {name: cells[index] for index, name in header[0].items() if index < len(cells)}
            if all(_is_blank(value) for value in values.values()):
                continue
            if len(rows) == MAX_ROWS:
                raise WorkbookError(
                    f"Il file ha più di {MAX_ROWS} movimenti: dividilo in più file."
                )
            rows.append(SheetRow(number=number, values=values))
    finally:
        book.close()
    if header is None or not rows:
        raise WorkbookError("Il file non contiene movimenti.")
    return SheetContent(rows=rows, ignored_columns=header[1])


def read_workbook(content: bytes) -> SheetContent:
    """The rows of the first sheet, whose first line with values is the header.

    Formulas are read as the value that Excel saved.

    Raises:
        WorkbookError: if the file is not a readable .xlsx, is too large, lacks
            a required column or has no rows.
    """
    try:
        _check_size(content)
        return _read_rows(content)
    except WorkbookError:
        raise
    except Exception as exc:
        # openpyxl has no exception of its own: a malformed file raises any type
        raise WorkbookError("Il file non è un Excel valido (.xlsx).") from exc


# ------------------------------------------------------------------------------
# Values of the cells
# ------------------------------------------------------------------------------
def parse_text(value: Any) -> str | None:
    """Text of a cell, None if blank."""
    if value is None:
        return None
    return ILLEGAL_CHARACTERS_RE.sub("", str(value)).strip() or None


def parse_date(value: Any) -> datetime:
    """Local date and time of a cell, without time zone.

    A date without a time (in Excel, midnight) becomes noon, like the recurring
    transactions: it stays on its day in the nearby time zones.

    Raises:
        CellError: if it is missing or not a date.
    """
    if _is_blank(value):
        raise CellError("Data mancante")
    parsed: datetime | None = None
    if isinstance(value, datetime):
        parsed = value.replace(tzinfo=None)
    elif isinstance(value, date):
        parsed = datetime.combine(value, time())
    elif isinstance(value, str):
        for text_format in ("%d/%m/%Y", "%d/%m/%Y %H:%M", "%Y-%m-%d", "%Y-%m-%d %H:%M"):
            try:
                parsed = datetime.strptime(value.strip(), text_format)
                break
            except ValueError:
                continue
    if parsed is None:
        raise CellError("Data non valida: usa il formato gg/mm/aaaa")
    if parsed.time() == time():
        return datetime.combine(parsed.date(), time(12))
    return parsed


# Digits with an optional decimal part, once the separators are normalized
_NUMBER = re.compile(r"[+-]?\d+(\.\d+)?")


def _parse_number_text(text: str, column: str) -> Decimal:
    """Number written as text, in the Italian or English notation.

    Raises:
        CellError: if it is not a number, or can be read in two ways ("1.234").
    """
    invalid = CellError(f"{column} non valido")
    compact = re.sub(r"[\s€]", "", text)
    comma, dot = compact.rfind(","), compact.rfind(".")
    if comma >= 0 and dot >= 0:
        decimal, thousands = (",", ".") if comma > dot else (".", ",")
        integer, _, fraction = compact.rpartition(decimal)
        if not re.fullmatch(rf"[+-]?\d{{1,3}}({re.escape(thousands)}\d{{3}})+", integer):
            raise invalid
        compact = f"{integer.replace(thousands, '')}.{fraction}"
    elif column == AMOUNT and re.fullmatch(r"[+-]?\d{1,3}([.,]\d{3})+", compact):
        raise CellError(f"{column} ambiguo: “{text.strip()[:30]}”. Usa una cella numerica")
    else:
        compact = compact.replace(",", ".")
    if not _NUMBER.fullmatch(compact):
        raise invalid
    return Decimal(compact)


def parse_number(value: Any, column: str, decimals: int, max_digits: int) -> Decimal:
    """Positive number of a cell, with `decimals` decimals.

    Raises:
        CellError: if it is missing, not a number, not positive or too large, or
            if an amount has more decimals.
    """
    if _is_blank(value):
        raise CellError(f"{column} mancante")
    if isinstance(value, str):
        number = _parse_number_text(value, column)
    elif isinstance(value, int | float | Decimal) and not isinstance(value, bool):
        number = Decimal(str(value))
    else:
        raise CellError(f"{column} non valido")
    if not number.is_finite():
        raise CellError(f"{column} non valido")
    if number <= 0:
        raise CellError(f"{column} deve essere maggiore di zero: il segno dipende dal tipo")
    if number >= Decimal(10) ** (max_digits - decimals):
        raise CellError(f"{column} troppo grande")
    try:
        rounded = number.quantize(Decimal(1).scaleb(-decimals))
    except InvalidOperation:
        raise CellError(f"{column} non valido") from None
    # Results of formulas such as 0.1 + 0.2 are not exact. A rate is rounded
    # anyway: one computed in Excel (1/3) has any number of decimals
    inexact = column == AMOUNT and abs(number - rounded) > Decimal("0.000001")
    if inexact or rounded == 0:
        raise CellError(f"{column} con più di {decimals} decimali")
    return rounded
