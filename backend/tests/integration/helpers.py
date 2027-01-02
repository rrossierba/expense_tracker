"""Helpers of the integration tests that call the API through `client`."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient

AuthHeaders = dict[str, str]


def set_now(monkeypatch: pytest.MonkeyPatch, now: datetime) -> None:
    """Make `now` the current time of periods, totals and balances.

    The session keeps the real time, so it does not expire.
    """

    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    for module in (
        "src.core.periods",
        "src.modules.analytics.service",
        "src.modules.transactions.service",
    ):
        monkeypatch.setattr(f"{module}.datetime", FixedDatetime)


def now_iso() -> str:
    """The current UTC time in ISO 8601 format."""
    return datetime.now(UTC).isoformat()


async def create_account(
    client: AsyncClient,
    headers: AuthHeaders,
    name: str = "Conto",
    initial_balance: str = "0.00",
    currency: str = "EUR",
) -> dict[str, Any]:
    """Create an account through the API and return its JSON."""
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
    """Create a transaction dated now through the API and return its JSON.

    `extra` adds fields to the request body (e.g. `destination_account_id`).
    """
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
    """Current balance of an account, read through the API."""
    response = await client.get(f"/accounts/{account_id}", headers=headers)
    assert response.status_code == 200, response.text
    return Decimal(str(response.json()["current_balance"]))
