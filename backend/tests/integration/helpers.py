from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from httpx import AsyncClient

AuthHeaders = dict[str, str]


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


async def create_account(
    client: AsyncClient,
    headers: AuthHeaders,
    name: str = "Conto",
    initial_balance: str = "0.00",
    currency: str = "EUR",
) -> dict[str, Any]:
    response = await client.post(
        "/accounts",
        json={"name": name, "initial_balance": initial_balance, "currency": currency},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_transaction(
    client: AsyncClient,
    headers: AuthHeaders,
    account_id: str,
    amount: str,
    tx_type: str = "EXPENSE",
    **extra: Any,
) -> dict[str, Any]:
    payload = {
        "account_id": account_id,
        "amount": amount,
        "type": tx_type,
        "date": now_iso(),
        **extra,
    }
    response = await client.post("/transactions", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def get_balance(
    client: AsyncClient, headers: AuthHeaders, account_id: str
) -> Decimal:
    response = await client.get(f"/accounts/{account_id}", headers=headers)
    assert response.status_code == 200, response.text
    return Decimal(str(response.json()["current_balance"]))
