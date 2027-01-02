"""Excel export and import of the transactions of an account."""

import io
from collections.abc import Awaitable, Callable
from datetime import datetime
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient, Response
from openpyxl import Workbook, load_workbook

from src.modules.transaction_files.workbook import MAX_FILE_BYTES
from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    get_balance,
    now_iso,
)

HEADER = (
    "Data", "Tipo", "Importo", "Valuta", "Esercente", "Nota", "Categoria", "Altro conto", "Cambio",
)


def make_file(*rows: tuple[Any, ...], header: tuple[str, ...] = HEADER) -> bytes:
    """An .xlsx file with the columns of the app and the given rows."""
    book = Workbook()
    for row in (header, *rows):
        book.worksheets[0].append(row)
    output = io.BytesIO()
    book.save(output)
    return output.getvalue()


def read_rows(content: bytes) -> list[tuple[Any, ...]]:
    """The rows of the first sheet, without the header."""
    return list(load_workbook(io.BytesIO(content)).worksheets[0].iter_rows(values_only=True))[1:]


async def _export(client: AsyncClient, headers: AuthHeaders, account_id: str) -> bytes:
    response = await client.get(f"/accounts/{account_id}/transactions/export", headers=headers)
    assert response.status_code == 200, response.text
    return response.content


async def _preview(
    client: AsyncClient, headers: AuthHeaders, account_id: str, content: bytes
) -> dict[str, Any]:
    response = await client.post(
        f"/accounts/{account_id}/transactions/import/preview", content=content, headers=headers
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _import(
    client: AsyncClient, headers: AuthHeaders, account_id: str, transactions: list[Any]
) -> Response:
    return await client.post(
        f"/accounts/{account_id}/transactions/import",
        json={"transactions": transactions},
        headers=headers,
    )


async def _category(
    client: AsyncClient, headers: AuthHeaders, name: str, **extra: Any
) -> dict[str, Any]:
    response = await client.post(
        "/categories", json={"name": name, "type": "EXPENSE", **extra}, headers=headers
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_an_exported_file_can_be_imported_again(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, "Corrente", "100.00")
    dollars = await create_account(client, auth_headers, "Dollari", currency="USD")
    parent = await _category(client, auth_headers, "Abitazione")
    child = await _category(client, auth_headers, "Bollette test", parent_id=parent["id"])
    await create_transaction(
        client, auth_headers, account["id"], "12.34",
        category_id=child["id"], payee="=Luce", description="marzo",
    )
    await create_transaction(client, auth_headers, account["id"], "50.00", "INCOME")
    await create_transaction(
        client, auth_headers, account["id"], "10.00", "TRANSFER",
        destination_account_id=dollars["id"], exchange_rate="1.0834",
    )
    await create_transaction(
        client, auth_headers, dollars["id"], "20.00", "TRANSFER",
        destination_account_id=account["id"], exchange_rate="0.5",
    )
    balances = [await get_balance(client, auth_headers, a["id"]) for a in (account, dollars)]

    content = await _export(client, auth_headers, account["id"])
    rows = read_rows(content)
    assert [row[1] for row in rows] == [
        "Spesa", "Entrata", "Trasferimento inviato", "Trasferimento ricevuto",
    ]
    assert rows[0][4] == "=Luce"
    assert rows[0][6] == "Abitazione > Bollette test"
    assert [row[3] for row in rows] == ["EUR", "EUR", "EUR", "USD"]

    # Everything is already there
    preview = await _preview(client, auth_headers, account["id"], content)
    assert [row["status"] for row in preview["rows"]] == ["DUPLICATE"] * 4

    # Imported all the same, it has the same effect on both accounts
    transactions = [row["transaction"] for row in preview["rows"]]
    assert transactions[0]["category_id"] == child["id"]
    response = await _import(client, auth_headers, account["id"], transactions)
    assert response.status_code == 201, response.text
    assert response.json() == {"created": 4}
    after = [await get_balance(client, auth_headers, a["id"]) for a in (account, dollars)]
    assert after == [Decimal("100.00") + (balances[0] - 100) * 2, balances[1] * 2]


async def test_the_preview_records_nothing_and_reports_every_problem(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, "Corrente")
    await create_account(client, auth_headers, "Dollari", currency="USD")
    day = datetime(2026, 3, 5)
    content = make_file(
        (day, "uscita", "1.234,50", None, "Bar"),
        (None, "Boh", -3),
        (day, "Spesa", 5, "EUR", None, None, "Inesistente"),
        (day, "Trasferimento inviato", 5),
        (day, "Trasferimento inviato", 5, None, None, None, None, "Fantasma"),
        (day, "Trasferimento inviato", 5, None, None, None, None, "Corrente"),
        (day, "Trasferimento inviato", 5, None, None, None, None, "Dollari"),
        (day, "Trasferimento ricevuto", 5, "EUR", None, None, None, "Dollari", 0.9),
        (day, "Spesa", 5, None, None, None, None, "Dollari"),
        (day, "Spesa", 5, "USD"),
        (day, "Spesa", 5, None, "x" * 151),
        (datetime(1990, 1, 1), "Spesa", 5),
    )
    rows = (await _preview(client, auth_headers, account["id"], content))["rows"]
    assert [row["row"] for row in rows] == list(range(2, 14))
    assert [row["status"] for row in rows] == ["NEW", "ERROR", "NEW"] + ["ERROR"] * 9
    assert Decimal(rows[0]["transaction"]["amount"]) == Decimal("1234.50")
    assert len(rows[1]["errors"]) == 3
    assert rows[2]["transaction"]["category_id"] is None
    assert "Inesistente" in rows[2]["warnings"][0]
    expected = [
        "mancante", "non esiste", "stesso conto", "Cambio mancante", "Valuta",
        "solo per i trasferimenti", "Valuta", "150", "2000",
    ]
    for row, text in zip(rows[3:], expected, strict=True):
        assert row["transaction"] is None
        assert text in row["errors"][0]

    listed = await client.get("/transactions", headers=auth_headers)
    assert listed.json() == []


async def test_each_recorded_transaction_matches_one_row(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    await create_transaction(
        client, auth_headers, account["id"], "1.20", payee="Bar", date="2026-03-05T08:00:00Z"
    )
    day = datetime(2026, 3, 5)
    content = make_file(
        (day, "Spesa", 1.2, None, " BAR "),
        (day, "Spesa", 1.2, None, "Bar"),
        (day, "Entrata", 1.2, None, "Bar"),
        (datetime(2026, 3, 6), "Spesa", 1.2, None, "Bar"),
    )
    rows = (await _preview(client, auth_headers, account["id"], content))["rows"]
    assert [row["status"] for row in rows] == ["DUPLICATE", "NEW", "NEW", "NEW"]


async def test_dates_are_in_the_time_zone_of_the_user(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    response = await client.patch(
        "/auth/me", json={"timezone": "Europe/Rome"}, headers=auth_headers
    )
    assert response.status_code == 200, response.text
    account = await create_account(client, auth_headers)
    # In Rome it is already the 6th
    await create_transaction(
        client, auth_headers, account["id"], "7.00", date="2026-03-05T23:30:00Z"
    )
    content = await _export(client, auth_headers, account["id"])
    assert read_rows(content)[0][0] == datetime(2026, 3, 6, 0, 30)

    rows = (
        await _preview(
            client, auth_headers, account["id"], make_file((datetime(2026, 3, 6), "Spesa", 7))
        )
    )["rows"]
    assert rows[0]["status"] == "DUPLICATE"
    imported = datetime.fromisoformat(rows[0]["transaction"]["date"])
    assert imported == datetime.fromisoformat("2026-03-06T11:00:00+00:00")


async def test_imported_rows_keep_a_stable_order(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    content = make_file(
        *[(datetime(2026, 3, 5), "Spesa", 1, None, f"n{index}") for index in range(60)]
    )
    rows = (await _preview(client, auth_headers, account["id"], content))["rows"]
    response = await _import(
        client, auth_headers, account["id"], [row["transaction"] for row in rows]
    )
    assert response.status_code == 201, response.text
    payees = []
    for offset in (0, 25, 50):
        page = await client.get(
            "/transactions", params={"limit": 25, "offset": offset}, headers=auth_headers
        )
        payees += [item["payee"] for item in page.json()]
    assert payees == [f"n{index}" for index in reversed(range(60))]


async def test_invalid_imports_record_nothing(
    client: AsyncClient, create_user: Callable[[], Awaitable[AuthHeaders]]
) -> None:
    owner, stranger = await create_user(), await create_user()
    account = await create_account(client, owner)
    other = await create_account(client, owner, "Altro")
    foreign = await create_account(client, stranger)
    foreign_category = await _category(client, stranger, "Privata")
    valid = {
        "account_id": account["id"],
        "destination_account_id": None,
        "category_id": None,
        "amount": "1.00",
        "exchange_rate": "1",
        "type": "EXPENSE",
        "date": now_iso(),
        "payee": None,
        "description": None,
    }
    transfer = {**valid, "type": "TRANSFER", "destination_account_id": other["id"]}
    cases = [
        ({**valid, "account_id": other["id"]}, 400),
        ({**valid, "destination_account_id": other["id"]}, 400),
        ({**valid, "exchange_rate": "2"}, 400),
        ({**transfer, "exchange_rate": "2"}, 400),
        ({**transfer, "destination_account_id": None}, 400),
        ({**transfer, "destination_account_id": account["id"]}, 400),
        ({**transfer, "destination_account_id": foreign["id"]}, 404),
        ({**valid, "category_id": foreign_category["id"]}, 404),
        ({**valid, "amount": "-1"}, 422),
        ({**valid, "tag_ids": []}, 422),
    ]
    for invalid, status in cases:
        response = await _import(client, owner, account["id"], [valid, invalid])
        assert response.status_code == status, response.text
    assert (await _import(client, owner, account["id"], [])).status_code == 422
    assert (await client.get("/transactions", headers=owner)).json() == []

    response = await _import(client, owner, account["id"], [valid, transfer])
    assert response.status_code == 201, response.text


async def test_files_of_other_users_accounts_are_not_found(
    client: AsyncClient, create_user: Callable[[], Awaitable[AuthHeaders]]
) -> None:
    owner, intruder = await create_user(), await create_user()
    account = await create_account(client, owner, "Segreto")
    base = f"/accounts/{account['id']}/transactions"
    content = make_file((datetime(2026, 3, 5), "Spesa", 1))
    responses = [
        await client.get(f"{base}/export", headers=intruder),
        await client.get(f"{base}/import-template", headers=intruder),
        await client.post(f"{base}/import/preview", content=content, headers=intruder),
    ]
    assert [response.status_code for response in responses] == [404] * 3

    # Nor can the name of someone else's account be probed with a transfer
    own = await create_account(client, intruder, "Mio")
    row = (datetime(2026, 3, 5), "Trasferimento inviato", 1, None, None, None, None, "Segreto")
    rows = (await _preview(client, intruder, own["id"], make_file(row)))["rows"]
    assert "non esiste" in rows[0]["errors"][0]


async def test_the_template_offers_the_users_choices(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, "Corrente")
    await create_account(client, auth_headers, "Risparmi")
    await _category(client, auth_headers, "Categoria di prova")
    response = await client.get(
        f"/accounts/{account['id']}/transactions/import-template", headers=auth_headers
    )
    assert response.status_code == 200
    book = load_workbook(io.BytesIO(response.content))
    assert tuple(cell.value for cell in book.worksheets[0][1]) == HEADER
    choices = {cell.value for row in book["Valori"].iter_rows() for cell in row}
    assert {"Spesa", "Categoria di prova", "Risparmi"} <= choices
    assert "Corrente" not in choices


@pytest.mark.parametrize(
    ("content", "status"), [(b"not a file", 400), (b"0" * (MAX_FILE_BYTES + 1), 413)]
)
async def test_unreadable_files_are_refused(
    client: AsyncClient, auth_headers: AuthHeaders, content: bytes, status: int
) -> None:
    account = await create_account(client, auth_headers)
    response = await client.post(
        f"/accounts/{account['id']}/transactions/import/preview",
        content=content,
        headers=auth_headers,
    )
    assert response.status_code == status


async def test_the_earlier_name_of_an_expense_is_still_read(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    content = make_file((datetime(2026, 3, 5), "Uscita", 5))
    rows = (await _preview(client, auth_headers, account["id"], content))["rows"]
    assert [(row["status"], row["transaction"]["type"]) for row in rows] == [("NEW", "EXPENSE")]


async def test_files_are_in_the_language_of_the_user(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    await create_transaction(client, auth_headers, account["id"], "7.00")
    italian = await _export(client, auth_headers, account["id"])

    response = await client.patch("/auth/me", json={"language": "en"}, headers=auth_headers)
    assert response.status_code == 200, response.text
    english = await _export(client, auth_headers, account["id"])
    sheet = load_workbook(io.BytesIO(english)).worksheets[0]
    assert sheet.title == "Transactions"
    assert [cell.value for cell in sheet[1]][:3] == ["Date", "Type", "Amount"]
    assert read_rows(english)[0][1] == "Expense"

    # A file in another language is read all the same, with errors in the user's
    for content in (italian, english):
        rows = (await _preview(client, auth_headers, account["id"], content))["rows"]
        assert [row["status"] for row in rows] == ["DUPLICATE"]
    wrong = make_file((None, "Spesa", 1))
    rows = (await _preview(client, auth_headers, account["id"], wrong))["rows"]
    assert rows[0]["errors"] == ["Date is missing"]
