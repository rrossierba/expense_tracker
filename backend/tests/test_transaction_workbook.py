"""Reading and writing of the Excel files, without the database."""

import io
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import pytest
from openpyxl import Workbook, load_workbook

from src.modules.transaction_files import workbook as wb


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
    assert wb.parse_number(value, wb.AMOUNT, 2, 14) == Decimal(expected)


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
        wb.parse_number(value, wb.AMOUNT, 2, 14)


def test_rates_are_rounded() -> None:
    assert wb.parse_number(1 / 3, wb.RATE, 10, 20) == Decimal("0.3333333333")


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
    assert wb.parse_date(value) == expected


@pytest.mark.parametrize("value", [None, "31/02/2026", "ieri", 45000])
def test_invalid_dates(value: Any) -> None:
    with pytest.raises(wb.CellError):
        wb.parse_date(value)


def test_headers_can_be_in_any_order_and_case() -> None:
    content = wb.read_workbook(
        make_file((), ("IMPORTO", "Saldo", " data ", "tipo"), (), (5, 99, "05/03/2026", "Uscita"))
    )
    assert content.ignored_columns == ["Saldo"]
    assert len(content.rows) == 1
    assert content.rows[0].values == {"Importo": 5, "Data": "05/03/2026", "Tipo": "Uscita"}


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
        wb.read_workbook(content)


def test_texts_are_never_written_as_formulas() -> None:
    payee = '=HYPERLINK("http://example.com","clic")'
    content = wb.write_workbook(
        [{"Data": datetime(2026, 3, 5, 12), "Tipo": "Uscita", "Importo": Decimal("1"), "Esercente": payee, "Nota": "a\x0bb"}],
        categories=["=1+1"],
        accounts=[],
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
    values = wb.read_workbook(content).rows[0].values
    assert values["Esercente"] == payee
    assert values["Nota"] == "ab"
