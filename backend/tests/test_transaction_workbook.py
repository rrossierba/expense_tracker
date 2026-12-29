"""Reading and writing of the Excel files, without the database."""

import io
import zipfile
from dataclasses import fields
from datetime import date, datetime
from decimal import Decimal
from string import Formatter
from typing import Any

import pytest
from openpyxl import Workbook, load_workbook

from src.modules.transaction_files import workbook as wb
from src.modules.transaction_files.texts import FILE_TEXTS, FileTexts

IT = FILE_TEXTS["it"]


def make_file(*rows: tuple[Any, ...]) -> bytes:
    """An .xlsx file with the given rows, header included."""
    book = Workbook()
    for row in rows:
        book.worksheets[0].append(row)
    output = io.BytesIO()
    book.save(output)
    return output.getvalue()


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (12, "12.00"),
        (12.5, "12.50"),
        (0.1 + 0.2, "0.30"),
        ("12,50", "12.50"),
        ("12.50", "12.50"),
        ("1.234,56", "1234.56"),
        ("1,234.56", "1234.56"),
        ("1.234.567,8 €", "1234567.80"),
    ],
)
def test_amounts(value: Any, expected: str) -> None:
    assert wb.parse_number(value, wb.AMOUNT, 2, 14, IT) == Decimal(expected)


@pytest.mark.parametrize(
    ("value", "message"),
    [
        (None, "mancante"),
        ("  ", "mancante"),
        ("abc", "non valido"),
        ("12,34.56", "non valido"),
        ("1.234", "ambiguo"),
        ("#REF!", "non valido"),
        (True, "non valido"),
        (float("nan"), "non valido"),
        (0, "maggiore di zero"),
        (-5, "maggiore di zero"),
        (1.239, "decimali"),
        (10**12, "troppo grande"),
    ],
)
def test_invalid_amounts(value: Any, message: str) -> None:
    with pytest.raises(wb.CellError, match=message):
        wb.parse_number(value, wb.AMOUNT, 2, 14, IT)


def test_rates_are_rounded() -> None:
    assert wb.parse_number(1 / 3, wb.RATE, 10, 20, IT) == Decimal("0.3333333333")


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (datetime(2026, 3, 5, 18, 30), datetime(2026, 3, 5, 18, 30)),
        (datetime(2026, 3, 5), datetime(2026, 3, 5, 12)),
        (date(2026, 3, 5), datetime(2026, 3, 5, 12)),
        ("05/03/2026", datetime(2026, 3, 5, 12)),
        ("05/03/2026 18:30", datetime(2026, 3, 5, 18, 30)),
        ("2026-03-05", datetime(2026, 3, 5, 12)),
    ],
)
def test_dates(value: Any, expected: datetime) -> None:
    assert wb.parse_date(value, IT) == expected


@pytest.mark.parametrize("value", [None, "31/02/2026", "ieri", 45000])
def test_invalid_dates(value: Any) -> None:
    with pytest.raises(wb.CellError):
        wb.parse_date(value, IT)


def test_headers_can_be_in_any_order_and_case() -> None:
    content = wb.read_workbook(
        make_file((), ("IMPORTO", "Saldo", " data ", "tipo"), (), (5, 99, "05/03/2026", "Uscita")), IT
    )
    assert content.ignored_columns == ["Saldo"]
    assert len(content.rows) == 1
    assert content.rows[0].values == {
        wb.AMOUNT: 5, wb.DATE: "05/03/2026", wb.TYPE: "Uscita",
    }


def _bomb() -> bytes:
    """A small zip that expands beyond the limit."""
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("xl/workbook.xml", b"0" * (wb.MAX_UNCOMPRESSED_BYTES + 1))
    return output.getvalue()


def _with_entities() -> bytes:
    """A valid file whose sheet declares XML entities ("billion laughs")."""
    source = make_file(("Data", "Tipo", "Importo"), ("05/03/2026", "Uscita", 1))
    output = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(source)) as old, zipfile.ZipFile(output, "w") as new:
        for item in old.infolist():
            data = old.read(item)
            if item.filename == "xl/worksheets/sheet1.xml":
                data = b'<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>' + data
            new.writestr(item, data)
    return output.getvalue()


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (b"", "non è un Excel"),
        (b"Data;Tipo;Importo", "non è un Excel"),
        (_with_entities(), "non è un Excel"),
        (_bomb(), "troppo grande"),
        (make_file(), "non contiene"),
        (make_file(("Data", "Tipo", "Importo")), "non contiene"),
        (make_file(("Data", "Importo"), ("05/03/2026", 1)), "Colonne mancanti: Tipo"),
        (make_file(("Data", "Tipo", "Importo", "data"), (1, 1, 1, 1)), "più di una volta"),
        (
            make_file(("Data", "Tipo", "Importo"), *[(1, 1, 1)] * (wb.MAX_ROWS + 1)),
            "dividilo",
        ),
    ],
    ids=["empty", "csv", "entities", "bomb", "blank", "no-rows", "missing", "repeated", "rows"],
)
def test_unreadable_files(content: bytes, message: str) -> None:
    with pytest.raises(wb.WorkbookError, match=message):
        wb.read_workbook(content, IT)


def test_texts_are_never_written_as_formulas() -> None:
    payee = '=HYPERLINK("http://example.com","clic")'
    content = wb.write_workbook(
        [
            {
                wb.DATE: datetime(2026, 3, 5, 12),
                wb.TYPE: "Uscita",
                wb.AMOUNT: Decimal("1"),
                wb.PAYEE: payee,
                wb.NOTE: "a\x0bb",
            }
        ],
        categories=["=1+1"],
        accounts=[],
        texts=IT,
    )
    book = load_workbook(io.BytesIO(content))
    formulas = [
        cell.value
        for sheet in book.worksheets
        for row in sheet.iter_rows()
        for cell in row
        if cell.data_type == "f"
    ]
    assert formulas == []
    values = wb.read_workbook(content, IT).rows[0].values
    assert values[wb.PAYEE] == payee
    assert values[wb.NOTE] == "ab"


@pytest.mark.parametrize("texts", FILE_TEXTS.values(), ids=FILE_TEXTS)
def test_a_file_can_be_read_in_every_language(texts: FileTexts) -> None:
    row = {wb.DATE: datetime(2026, 3, 5, 12), wb.TYPE: "x", wb.AMOUNT: 1, wb.RATE: 2}
    content = wb.write_workbook([row], ["c"], ["a"], texts)
    for reader in FILE_TEXTS.values():
        read = wb.read_workbook(content, reader)
        assert read.ignored_columns == []
        assert {name: value for name, value in read.rows[0].values.items() if value} == row


def test_a_name_means_the_same_in_every_language() -> None:
    """Files are read without knowing their language: no name can be ambiguous."""
    for field in ("columns", "types"):
        meanings: dict[str, str] = {}
        for texts in FILE_TEXTS.values():
            for key, name in getattr(texts, field).items():
                assert meanings.setdefault(wb.normalize(name), key) == key


def test_every_message_takes_the_same_values_in_every_language() -> None:
    def placeholders(text: str) -> set[str | None]:
        return {field for _, field, _, _ in Formatter().parse(text) if field is not None}

    for field in fields(FileTexts):
        values = [getattr(texts, field.name) for texts in FILE_TEXTS.values()]
        if isinstance(values[0], dict):
            assert all(list(value) == list(values[0]) for value in values), field.name
        else:
            assert all(placeholders(v) == placeholders(values[0]) for v in values), field.name


def test_errors_are_in_the_language_of_the_user() -> None:
    with pytest.raises(wb.CellError, match="^Amount is missing$"):
        wb.parse_number(None, wb.AMOUNT, 2, 14, FILE_TEXTS["en"])
    with pytest.raises(wb.WorkbookError, match="Faltan columnas: Tipo"):
        wb.read_workbook(make_file(("Data", "Importo"), ("05/03/2026", 1)), FILE_TEXTS["es"])
