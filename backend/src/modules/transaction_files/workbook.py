"""Reading and writing of the Excel files, without access to the database.

Names of the columns, values and messages are in the language of the user (see
`texts.py`). A file is read whatever its language, so that one exported before
changing language can still be imported.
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

from src.modules.transaction_files.texts import (
    AMOUNT,
    CATEGORY,
    CURRENCY,
    DATE,
    FILE_TEXTS,
    NOTE,
    OTHER_ACCOUNT,
    PAYEE,
    RATE,
    TYPE,
    FileTexts,
)

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

MAX_FILE_BYTES = 2 * 1024 * 1024
# An .xlsx is a zip: a small file can expand to gigabytes
MAX_UNCOMPRESSED_BYTES = 30 * 1024 * 1024
MAX_ROWS = 5000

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

NUMBER_FORMATS = {DATE: "dd/mm/yyyy hh:mm", AMOUNT: "#,##0.00", RATE: "0.##########"}


class WorkbookError(ValueError):
    """The file cannot be read at all; the message is for the user."""


class CellError(ValueError):
    """The value of a cell is not valid; the message is for the user."""


@dataclass(frozen=True)
class SheetRow:
    """A row with at least one value, by column (`DATE`, `TYPE`…)."""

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
    sheet: Worksheet, choices_sheet: Worksheet, column: str, name: str, choices: Sequence[str]
) -> None:
    """Offer `choices` in a drop-down list on the cells of `column`, called `name`.

    The values are in a sheet of their own: a list written in the rule is
    limited to 255 characters. Other values are allowed, and checked on import.
    """
    if not choices:
        return
    index = choices_sheet.max_column + 1 if choices_sheet["A1"].value else 1
    for row, value in enumerate((name, *choices), start=1):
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
    rows: Iterable[dict[str, Any]],
    categories: Sequence[str],
    accounts: Sequence[str],
    texts: FileTexts,
) -> bytes:
    """An .xlsx file with `rows`, given by column (`DATE`, `TYPE`…).

    `categories` and `accounts` are offered as choices in their columns.
    """
    book = Workbook()
    sheet = book.worksheets[0]
    sheet.title = texts.sheet
    for index, (column, width) in enumerate(COLUMN_WIDTHS.items(), start=1):
        header = sheet.cell(row=1, column=index, value=texts.columns[column])
        header.font = Font(bold=True)
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.freeze_panes = "A2"

    for number, row in enumerate(rows, start=2):
        for index, column in enumerate(COLUMNS, start=1):
            value = row.get(column)
            if value is None:
                continue
            cell = sheet.cell(row=number, column=index)
            _write(cell, value)
            if column in NUMBER_FORMATS:
                cell.number_format = NUMBER_FORMATS[column]

    choices_sheet = book.create_sheet(texts.choices_sheet)
    for column, choices in (
        (TYPE, tuple(texts.types.values())),
        (CATEGORY, categories),
        (OTHER_ACCOUNT, accounts),
    ):
        _add_choices(sheet, choices_sheet, column, texts.columns[column], choices)

    output = io.BytesIO()
    book.save(output)
    return output.getvalue()


# ------------------------------------------------------------------------------
# Reading
# ------------------------------------------------------------------------------
def _check_size(content: bytes, texts: FileTexts) -> None:
    """Refuse a file that expands too much, before reading it.

    The declared sizes can be trusted: `zipfile` never extracts more than them.

    Raises:
        WorkbookError: if the contents are too large.
    """
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        if sum(item.file_size for item in archive.infolist()) > MAX_UNCOMPRESSED_BYTES:
            raise WorkbookError(texts.file_too_large)


def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _read_header(cells: Sequence[Any], texts: FileTexts) -> tuple[dict[int, str], list[str]]:
    """Position of each known column, named in any language, and the other headers.

    Raises:
        WorkbookError: if a column is repeated or a required one is missing.
    """
    known = {
        normalize(name): column
        for language_texts in FILE_TEXTS.values()
        for column, name in language_texts.columns.items()
    }
    positions: dict[int, str] = {}
    ignored: list[str] = []
    for index, cell in enumerate(cells):
        if _is_blank(cell):
            continue
        column = known.get(normalize(str(cell)))
        if column is None:
            ignored.append(str(cell).strip()[:100])
        elif column in positions.values():
            raise WorkbookError(texts.repeated_column.format(name=texts.columns[column]))
        else:
            positions[index] = column
    missing = [
        texts.columns[column] for column in REQUIRED_COLUMNS if column not in positions.values()
    ]
    if missing:
        raise WorkbookError(texts.missing_columns.format(names=", ".join(missing)))
    return positions, ignored


def _read_rows(content: bytes, texts: FileTexts) -> SheetContent:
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
                header = _read_header(cells, texts)
                continue
            values = {
                column: cells[index] for index, column in header[0].items() if index < len(cells)
            }
            if all(_is_blank(value) for value in values.values()):
                continue
            if len(rows) == MAX_ROWS:
                raise WorkbookError(texts.too_many_rows.format(max=MAX_ROWS))
            rows.append(SheetRow(number=number, values=values))
    finally:
        book.close()
    if header is None or not rows:
        raise WorkbookError(texts.no_rows)
    return SheetContent(rows=rows, ignored_columns=header[1])


def read_workbook(content: bytes, texts: FileTexts) -> SheetContent:
    """The rows of the first sheet, whose first line with values is the header.

    Formulas are read as the value that Excel saved.

    Raises:
        WorkbookError: if the file is not a readable .xlsx, is too large, lacks
            a required column or has no rows.
    """
    try:
        _check_size(content, texts)
        return _read_rows(content, texts)
    except WorkbookError:
        raise
    except Exception as exc:
        # openpyxl has no exception of its own: a malformed file raises any type
        raise WorkbookError(texts.not_excel) from exc


# ------------------------------------------------------------------------------
# Values of the cells
# ------------------------------------------------------------------------------
def parse_text(value: Any) -> str | None:
    """Text of a cell, None if blank."""
    if value is None:
        return None
    return ILLEGAL_CHARACTERS_RE.sub("", str(value)).strip() or None


def parse_date(value: Any, texts: FileTexts) -> datetime:
    """Local date and time of a cell, without time zone.

    A date without a time (in Excel, midnight) becomes noon, like the recurring
    transactions: it stays on its day in the nearby time zones.

    Raises:
        CellError: if it is missing or not a date.
    """
    if _is_blank(value):
        raise CellError(texts.missing.format(name=texts.columns[DATE]))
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
        raise CellError(texts.invalid_date)
    if parsed.time() == time():
        return datetime.combine(parsed.date(), time(12))
    return parsed


# Digits with an optional decimal part, once the separators are normalized
_NUMBER = re.compile(r"[+-]?\d+(\.\d+)?")


def _parse_number_text(text: str, column: str, texts: FileTexts) -> Decimal:
    """Number written as text, in the Italian or English notation.

    Raises:
        CellError: if it is not a number, or can be read in two ways ("1.234").
    """
    name = texts.columns[column]
    invalid = CellError(texts.invalid.format(name=name))
    compact = re.sub(r"[\s€]", "", text)
    comma, dot = compact.rfind(","), compact.rfind(".")
    if comma >= 0 and dot >= 0:
        decimal, thousands = (",", ".") if comma > dot else (".", ",")
        integer, _, fraction = compact.rpartition(decimal)
        if not re.fullmatch(rf"[+-]?\d{{1,3}}({re.escape(thousands)}\d{{3}})+", integer):
            raise invalid
        compact = f"{integer.replace(thousands, '')}.{fraction}"
    elif column == AMOUNT and re.fullmatch(r"[+-]?\d{1,3}([.,]\d{3})+", compact):
        raise CellError(texts.ambiguous.format(name=name, value=text.strip()[:30]))
    else:
        compact = compact.replace(",", ".")
    if not _NUMBER.fullmatch(compact):
        raise invalid
    return Decimal(compact)


def parse_number(
    value: Any, column: str, decimals: int, max_digits: int, texts: FileTexts
) -> Decimal:
    """Positive number of a cell, with `decimals` decimals.

    Raises:
        CellError: if it is missing, not a number, not positive or too large, or
            if an amount has more decimals.
    """
    name = texts.columns[column]
    if _is_blank(value):
        raise CellError(texts.missing.format(name=name))
    if isinstance(value, str):
        number = _parse_number_text(value, column, texts)
    elif isinstance(value, int | float | Decimal) and not isinstance(value, bool):
        number = Decimal(str(value))
    else:
        raise CellError(texts.invalid.format(name=name))
    if not number.is_finite():
        raise CellError(texts.invalid.format(name=name))
    if number <= 0:
        raise CellError(texts.not_positive.format(name=name))
    if number >= Decimal(10) ** (max_digits - decimals):
        raise CellError(texts.too_big.format(name=name))
    try:
        rounded = number.quantize(Decimal(1).scaleb(-decimals))
    except InvalidOperation:
        raise CellError(texts.invalid.format(name=name)) from None
    # Results of formulas such as 0.1 + 0.2 are not exact. A rate is rounded
    # anyway: one computed in Excel (1/3) has any number of decimals
    inexact = column == AMOUNT and abs(number - rounded) > Decimal("0.000001")
    if inexact or rounded == 0:
        raise CellError(texts.too_many_decimals.format(name=name, max=decimals))
    return rounded
