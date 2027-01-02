"""Account balances and dashboard totals derived from the transactions."""

from decimal import Decimal

from httpx import AsyncClient

from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    get_balance,
)


async def test_balance_is_derived_from_income_expenses_and_transfers(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    checking = await create_account(client, auth_headers, "Corrente", "100.00")
    savings = await create_account(client, auth_headers, "Risparmi", "0.00")

    await create_transaction(client, auth_headers, checking["id"], "50.00", "INCOME")
    await create_transaction(client, auth_headers, checking["id"], "30.00", "EXPENSE")
    await create_transaction(
        client,
        auth_headers,
        checking["id"],
        "20.00",
        "TRANSFER",
        destination_account_id=savings["id"],
    )

    # 100 + 50 - 30 - 20
    assert await get_balance(client, auth_headers, checking["id"]) == Decimal("100.00")
    assert await get_balance(client, auth_headers, savings["id"]) == Decimal("20.00")


async def test_dashboard_net_worth_and_monthly_totals(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    checking = await create_account(client, auth_headers, "Corrente", "100.00")
    savings = await create_account(client, auth_headers, "Risparmi", "10.00")
    await create_transaction(client, auth_headers, checking["id"], "40.00", "INCOME")
    await create_transaction(client, auth_headers, checking["id"], "15.00", "EXPENSE")
    await create_transaction(
        client,
        auth_headers,
        checking["id"],
        "25.00",
        "TRANSFER",
        destination_account_id=savings["id"],
    )

    response = await client.get("/analytics/summary", headers=auth_headers)
    assert response.status_code == 200
    summary = response.json()

    assert Decimal(str(summary["total_income"])) == Decimal("40.00")
    assert Decimal(str(summary["total_expense"])) == Decimal("15.00")
    # Transfers move money between accounts: net worth only changes by 40 - 15
    assert Decimal(str(summary["net_worth"])) == Decimal("135.00")


async def test_deleting_a_transaction_restores_the_balance(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, "Corrente", "100.00")
    tx = await create_transaction(client, auth_headers, account["id"], "30.00")
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("70.00")

    response = await client.delete(f"/transactions/{tx['id']}", headers=auth_headers)
    assert response.status_code == 204
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("100.00")


async def test_correcting_the_initial_balance_moves_the_current_one(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="1000.00")
    await create_transaction(client, auth_headers, account["id"], "250.00")
    url = f"/accounts/{account['id']}"

    corrected = await client.patch(
        url, json={"initial_balance": "-100.50"}, headers=auth_headers
    )
    assert corrected.status_code == 200, corrected.text
    assert Decimal(corrected.json()["initial_balance"]) == Decimal("-100.50")
    assert Decimal(corrected.json()["current_balance"]) == Decimal("-350.50")

    # Not touched by the other changes, and never empty
    renamed = await client.patch(url, json={"name": "Altro"}, headers=auth_headers)
    assert Decimal(renamed.json()["initial_balance"]) == Decimal("-100.50")
    refused = await client.patch(url, json={"initial_balance": None}, headers=auth_headers)
    assert refused.status_code == 422
