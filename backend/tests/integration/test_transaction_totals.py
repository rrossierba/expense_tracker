"""Filters of the transactions, and the totals of what they match."""

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.exchange_rates.models import ExchangeRate, RateSource
from tests.integration.helpers import AuthHeaders, create_account, create_transaction


async def _create(client: AsyncClient, headers: AuthHeaders, path: str, **body: Any) -> str:
    response = await client.post(path, json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def _totals(client: AsyncClient, headers: AuthHeaders, **params: Any) -> dict[str, Any]:
    response = await client.get("/transactions/totals", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def _ids(client: AsyncClient, headers: AuthHeaders, **params: Any) -> set[str]:
    response = await client.get("/transactions", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return {item["id"] for item in response.json()}


async def test_totals_cover_every_page_and_leave_out_transfers(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    other = await create_account(client, auth_headers, name="Altro")
    for _ in range(3):
        await create_transaction(client, auth_headers, account["id"], "10.10")
    await create_transaction(client, auth_headers, account["id"], "100.00", "INCOME")
    await create_transaction(
        client, auth_headers, account["id"], "7.00", "TRANSFER", destination_account_id=other["id"]
    )

    # The list shows a page, the totals are of everything
    assert len(await _ids(client, auth_headers, limit=2)) == 2
    totals = await _totals(client, auth_headers)
    assert totals["count"] == 5
    assert Decimal(totals["total_expense"]) == Decimal("30.30")
    assert Decimal(totals["total_income"]) == Decimal("100.00")
    assert totals["base_currency"] == "EUR"

    summary = (await client.get("/analytics/summary", headers=auth_headers)).json()
    assert Decimal(summary["total_expense"]) == Decimal(totals["total_expense"])


async def test_totals_without_matches_are_zero(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    totals = await _totals(client, auth_headers, search="nothing")
    assert totals["count"] == 0
    assert Decimal(totals["total_expense"]) == 0


async def test_filters_by_tag_and_without_category(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    other = await create_account(client, auth_headers, name="Altro")
    category = await _create(client, auth_headers, "/categories", name="Casa", type="EXPENSE")
    tag = await _create(client, auth_headers, "/tags", name="Viaggio")
    second_tag = await _create(client, auth_headers, "/tags", name="Lavoro")

    tagged = await create_transaction(
        client, auth_headers, account["id"], "5.00", category_id=category,
        tag_ids=[tag, second_tag],
    )
    plain = await create_transaction(client, auth_headers, account["id"], "3.00")
    await create_transaction(
        client, auth_headers, account["id"], "7.00", "TRANSFER", destination_account_id=other["id"]
    )

    assert await _ids(client, auth_headers, tag_id=tag) == {tagged["id"]}
    by_tag = await _totals(client, auth_headers, tag_id=tag)
    assert (by_tag["count"], Decimal(by_tag["total_expense"])) == (1, Decimal("5.00"))

    # A transfer never has a category: it is not one still to classify
    assert await _ids(client, auth_headers, uncategorized=True) == {plain["id"]}
    without = await _totals(client, auth_headers, uncategorized=True)
    assert (without["count"], Decimal(without["total_expense"])) == (1, Decimal("3.00"))


async def test_totals_convert_each_day_and_report_missing_rates(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    dollars = await create_account(client, auth_headers, name="Dollari", currency="USD")
    yen = await create_account(client, auth_headers, name="Yen", currency="JPY")
    today = date.today()
    old_day = today - timedelta(days=400)
    db_session.add_all(
        ExchangeRate(
            base_currency="EUR",
            quote_currency="USD",
            rate=Decimal(rate),
            rate_date=day,
            source=RateSource.ECB,
        )
        for day, rate in ((old_day - timedelta(days=1), "2"), (today - timedelta(days=30), "4"))
    )
    await db_session.commit()
    await create_transaction(
        client, auth_headers, dollars["id"], "8.00", date=f"{old_day}T12:00:00Z"
    )
    await create_transaction(client, auth_headers, dollars["id"], "8.00")
    await create_transaction(client, auth_headers, yen["id"], "500.00")

    totals = await _totals(client, auth_headers)
    assert Decimal(totals["total_expense"]) == Decimal("6.00")  # 8 / 2 + 8 / 4
    assert totals["unconverted_currencies"] == ["JPY"]
    assert totals["count"] == 3


async def test_other_users_are_never_counted(client: AsyncClient, create_user) -> None:
    owner, stranger = await create_user(), await create_user()
    account = await create_account(client, owner)
    tag = await _create(client, owner, "/tags", name="Viaggio")
    await create_transaction(client, owner, account["id"], "5.00", tag_ids=[tag])

    for params in ({}, {"tag_id": tag}, {"account_id": account["id"]}):
        assert (await _totals(client, stranger, **params))["count"] == 0
        assert await _ids(client, stranger, **params) == set()


async def test_totals_need_a_session(client: AsyncClient) -> None:
    assert (await client.get("/transactions/totals")).status_code == 401
