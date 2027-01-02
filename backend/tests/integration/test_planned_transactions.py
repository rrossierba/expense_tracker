"""Transactions dated after today: planned, so not in balances and totals yet.

It is 23:30 of 15 June 2026 in Rome, already the next day further east.
"""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient

from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    get_balance,
    set_now,
)

NOW = datetime(2026, 6, 15, 21, 30, tzinfo=UTC)
LATER_TODAY = "2026-06-15T21:50:00Z"  # 23:50 in Rome
TOMORROW = "2026-06-15T22:10:00Z"  # 00:10 of the 16th in Rome


@pytest.fixture(autouse=True)
async def rome_in_june(
    client: AsyncClient, auth_headers: AuthHeaders, monkeypatch: pytest.MonkeyPatch
) -> None:
    await client.patch("/auth/me", json={"timezone": "Europe/Rome"}, headers=auth_headers)
    set_now(monkeypatch, NOW)


async def _get(client: AsyncClient, headers: AuthHeaders, path: str, **params: Any) -> Any:
    response = await client.get(path, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_no_view_counts_an_expense_before_its_day(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="1000.00")
    for when, amount in [(LATER_TODAY, "20.00"), (TOMORROW, "99.00")]:
        await create_transaction(
            client, auth_headers, account["id"], amount, date=when, payee=amount
        )
    budgets = []
    for period in ("MONTHLY", "YEARLY"):
        response = await client.post(
            "/budgets", json={"amount_limit": "100.00", "period": period}, headers=auth_headers
        )
        budgets.append(response.json()["spent_amount"])

    summary = await _get(client, auth_headers, "/analytics/summary")
    june = await _get(
        client,
        auth_headers,
        "/analytics/summary",
        start_date="2026-05-31T22:00:00Z",
        end_date="2026-06-30T21:59:59Z",
    )
    breakdown = await _get(client, auth_headers, "/analytics/categories")
    trend = await _get(client, auth_headers, "/analytics/trends", months=1)
    daily = await _get(client, auth_headers, "/analytics/daily")
    totals = await _get(client, auth_headers, "/transactions/totals")
    spent = [
        summary["total_expense"],
        june["total_expense"],
        breakdown["total_expense"],
        trend["data"][0]["total_expense"],
        daily["total_expense"],
        totals["total_expense"],
        *budgets,
    ]
    assert [Decimal(value) for value in spent] == [Decimal("20.00")] * 8

    assert await get_balance(client, auth_headers, account["id"]) == Decimal("980.00")
    assert Decimal(summary["net_worth"]) == Decimal("980.00")

    # It is announced, and still counts for the end of the month
    assert totals["count"] == 2
    assert Decimal(totals["upcoming_expense"]) == Decimal("99.00")
    assert [(item["payee"], item["expected_date"]) for item in daily["upcoming"]] == [
        ("99.00", "2026-06-16")
    ]
    assert daily["upcoming"][0]["recurring_id"] is None
    assert Decimal(daily["upcoming_expense"]) == Decimal("99.00")
    assert Decimal(daily["projected_net"]) == Decimal("-119.00")


async def test_it_counts_from_its_day(
    client: AsyncClient, auth_headers: AuthHeaders, monkeypatch: pytest.MonkeyPatch
) -> None:
    account = await create_account(client, auth_headers)
    await create_transaction(client, auth_headers, account["id"], "99.00", "INCOME", date=TOMORROW)
    assert await get_balance(client, auth_headers, account["id"]) == 0

    set_now(monkeypatch, datetime(2026, 6, 15, 22, 1, tzinfo=UTC))
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("99.00")
    daily = await _get(client, auth_headers, "/analytics/daily")
    assert Decimal(daily["total_income"]) == Decimal("99.00")
    assert daily["upcoming"] == []


async def test_a_planned_transfer_moves_no_money_yet(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    source = await create_account(client, auth_headers, initial_balance="100.00")
    target = await create_account(client, auth_headers, name="Altro")
    await create_transaction(
        client,
        auth_headers,
        source["id"],
        "30.00",
        "TRANSFER",
        destination_account_id=target["id"],
        date=TOMORROW,
    )
    assert await get_balance(client, auth_headers, source["id"]) == Decimal("100.00")
    assert await get_balance(client, auth_headers, target["id"]) == 0
    daily = await _get(client, auth_headers, "/analytics/daily")
    assert daily["upcoming"] == []


async def test_planned_transactions_and_occurrences_are_listed_together(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    await create_transaction(
        client, auth_headers, account["id"], "5.00", date="2026-06-20T10:00:00Z", payee="Planned"
    )
    for payee in ("First", "Second"):
        response = await client.post(
            "/recurring-transactions",
            json={
                "account_id": account["id"],
                "amount": "10.00",
                "type": "EXPENSE",
                "frequency": "MONTHLY",
                "start_date": "2026-06-20",
                "payee": payee,
            },
            headers=auth_headers,
        )
        assert response.status_code == 201, response.text

    daily = await _get(client, auth_headers, "/analytics/daily")
    assert {item["payee"] for item in daily["upcoming"]} == {"Planned", "First", "Second"}
    assert Decimal(daily["upcoming_expense"]) == Decimal("25.00")
