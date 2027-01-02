"""Multi-currency: conversions into the base currency and transfer rates."""

from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.exchange_rates.service import store_ecb_rates
from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    get_balance,
)


async def _summary(client: AsyncClient, headers: AuthHeaders) -> dict:
    response = await client.get("/analytics/summary", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_net_worth_uses_manual_rate(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    await create_account(client, auth_headers, "Euro", "100.00", "EUR")
    await create_account(client, auth_headers, "Dollari", "100.00", "USD")
    response = await client.post(
        "/exchange-rates/manual",
        json={
            "base_currency": "USD",
            "quote_currency": "EUR",
            "rate": "0.9",
            "rate_date": "2020-01-01",
        },
        headers=auth_headers,
    )
    assert response.status_code == 201, response.text

    summary = await _summary(client, auth_headers)
    assert summary["base_currency"] == "EUR"
    assert Decimal(summary["net_worth"]) == Decimal("190.00")
    assert summary["unconverted_currencies"] == []
    usd = next(a for a in summary["account_balances"] if a["currency"] == "USD")
    assert Decimal(usd["current_balance"]) == Decimal("100.00")
    assert Decimal(usd["current_balance_base"]) == Decimal("90.00")


async def test_net_worth_uses_ecb_rates(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await store_ecb_rates(db_session, [(date(2020, 1, 2), "USD", Decimal("1.25"))])
    await create_account(client, auth_headers, "Euro", "100.00", "EUR")
    await create_account(client, auth_headers, "Dollari", "125.00", "USD")

    summary = await _summary(client, auth_headers)
    assert Decimal(summary["net_worth"]) == Decimal("200.00")

    current = (await client.get("/exchange-rates/current", headers=auth_headers)).json()
    assert len(current) == 1
    assert current[0]["currency"] == "USD"
    assert Decimal(current[0]["rate"]) == Decimal("0.8")
    assert current[0]["rate_date"] == "2020-01-02"
    assert current[0]["source"] == "ECB"


async def test_currencies_without_rate_are_reported_not_added(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    euro = await create_account(client, auth_headers, "Euro", "100.00", "EUR")
    francs = await create_account(client, auth_headers, "Franchi", "50.00", "CHF")
    await create_transaction(client, auth_headers, euro["id"], "10.00")
    await create_transaction(client, auth_headers, francs["id"], "20.00")

    summary = await _summary(client, auth_headers)
    assert Decimal(summary["net_worth"]) == Decimal("90.00")
    assert Decimal(summary["total_expense"]) == Decimal("10.00")
    assert summary["unconverted_currencies"] == ["CHF"]


async def test_expenses_in_other_currencies_are_converted(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    euro = await create_account(client, auth_headers, "Euro", "0.00", "EUR")
    dollars = await create_account(client, auth_headers, "Dollari", "0.00", "USD")
    await client.post(
        "/exchange-rates/manual",
        json={"base_currency": "EUR", "quote_currency": "USD", "rate": "2", "rate_date": "2020-01-01"},
        headers=auth_headers,
    )
    await create_transaction(client, auth_headers, euro["id"], "10.00")
    await create_transaction(client, auth_headers, dollars["id"], "10.00")

    summary = await _summary(client, auth_headers)
    assert Decimal(summary["total_expense"]) == Decimal("15.00")
    breakdown = (await client.get("/analytics/categories", headers=auth_headers)).json()
    assert Decimal(breakdown["total_expense"]) == Decimal("15.00")
    trend = (await client.get("/analytics/trends?months=1", headers=auth_headers)).json()
    assert Decimal(trend["data"][-1]["total_expense"]) == Decimal("15.00")


async def test_transfer_between_currencies_applies_exchange_rate(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    euro = await create_account(client, auth_headers, "Euro", "100.00", "EUR")
    dollars = await create_account(client, auth_headers, "Dollari", "0.00", "USD")
    await create_transaction(
        client,
        auth_headers,
        euro["id"],
        "50.00",
        "TRANSFER",
        destination_account_id=dollars["id"],
        exchange_rate="1.1",
    )
    assert await get_balance(client, auth_headers, euro["id"]) == Decimal("50.00")
    assert await get_balance(client, auth_headers, dollars["id"]) == Decimal("55.00")


async def test_exchange_rate_is_refused_where_it_does_not_apply(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    first = await create_account(client, auth_headers, "A", "100.00", "EUR")
    second = await create_account(client, auth_headers, "B", "0.00", "EUR")
    base = {"amount": "10.00", "date": "2026-12-01T10:00:00Z", "exchange_rate": "1.5"}

    same_currency = await client.post(
        "/transactions",
        json={**base, "account_id": first["id"], "type": "TRANSFER", "destination_account_id": second["id"]},
        headers=auth_headers,
    )
    expense = await client.post(
        "/transactions",
        json={**base, "account_id": first["id"], "type": "EXPENSE"},
        headers=auth_headers,
    )
    assert same_currency.status_code == 400
    assert expense.status_code == 400


async def test_manual_rates_are_private(
    client: AsyncClient, create_user
) -> None:
    owner = await create_user()
    other = await create_user()
    created = await client.post(
        "/exchange-rates/manual",
        json={"base_currency": "USD", "quote_currency": "EUR", "rate": "0.9", "rate_date": "2026-12-01"},
        headers=owner,
    )
    rate_id = created.json()["id"]

    assert (await client.get("/exchange-rates/manual", headers=other)).json() == []
    response = await client.delete(f"/exchange-rates/manual/{rate_id}", headers=other)
    assert response.status_code == 404
    response = await client.delete(f"/exchange-rates/manual/{rate_id}", headers=owner)
    assert response.status_code == 204


@pytest.mark.parametrize(
    ("source", "destination", "amount", "rate", "received"),
    [
        ("EUR", "IDR", "100.00", "19531.25", "1953125.00"),
        # With 6 decimals the rate would become 0.000051: 99.61 EUR
        ("IDR", "EUR", "1953125.00", "0.0000512", "100.00"),
    ],
)
async def test_transfers_with_very_different_currencies(
    client: AsyncClient,
    auth_headers: AuthHeaders,
    source: str,
    destination: str,
    amount: str,
    rate: str,
    received: str,
) -> None:
    origin = await create_account(
        client, auth_headers, initial_balance=amount, currency=source
    )
    target = await create_account(client, auth_headers, currency=destination)
    transfer = {
        "account_id": origin["id"],
        "destination_account_id": target["id"],
        "amount": amount,
        "type": "TRANSFER",
        "exchange_rate": rate,
    }
    response = await client.post(
        "/transactions",
        json={**transfer, "date": "2026-12-01T10:00:00Z"},
        headers=auth_headers,
    )
    assert response.status_code == 201, response.text
    assert await get_balance(client, auth_headers, target["id"]) == Decimal(received)

    recurring = await client.post(
        "/recurring-transactions",
        json={**transfer, "frequency": "MONTHLY", "start_date": "2026-12-01"},
        headers=auth_headers,
    )
    assert recurring.status_code == 201, recurring.text
    assert Decimal(recurring.json()["exchange_rate"]) == Decimal(rate)


async def _pair_rate(client: AsyncClient, headers: AuthHeaders, **params: str) -> dict:
    query = {"base_currency": "EUR", "quote_currency": "USD", "on": "2024-06-10", **params}
    response = await client.get("/exchange-rates/pair", params=query, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_pair_rate_is_the_one_of_the_day(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await store_ecb_rates(
        db_session,
        [
            (date(2024, 6, 7), "USD", Decimal("1.25")),
            (date(2024, 6, 11), "USD", Decimal("1.50")),
            (date(2024, 6, 7), "GBP", Decimal("0.80")),
        ],
    )
    # No rates on the 9th and 10th: the one of the 7th is in force
    rate = await _pair_rate(client, auth_headers)
    assert (Decimal(rate["rate"]), rate["rate_date"], rate["source"]) == (
        Decimal("1.25"),
        "2024-06-07",
        "ECB",
    )
    rate = await _pair_rate(client, auth_headers, on="2024-06-11")
    assert Decimal(rate["rate"]) == Decimal("1.5")
    # Neither of the two is the euro
    rate = await _pair_rate(client, auth_headers, base_currency="gbp")
    assert Decimal(rate["rate"]) == Decimal("1.5625")


async def test_pair_rate_prefers_manual_rates_and_fits_a_transfer(
    client: AsyncClient, auth_headers: AuthHeaders, create_user
) -> None:
    response = await client.post(
        "/exchange-rates/manual",
        json={
            "base_currency": "USD",
            "quote_currency": "EUR",
            "rate": "0.9",
            "rate_date": "2024-01-01",
        },
        headers=auth_headers,
    )
    assert response.status_code == 201, response.text

    rate = await _pair_rate(client, auth_headers)
    assert (rate["rate"], rate["source"]) == ("1.1111111111", "MANUAL")
    source = await create_account(client, auth_headers, "Euro", "100.00", "EUR")
    destination = await create_account(client, auth_headers, "Dollari", "0.00", "USD")
    await create_transaction(
        client,
        auth_headers,
        source["id"],
        "90.00",
        "TRANSFER",
        destination_account_id=destination["id"],
        exchange_rate=rate["rate"],
    )
    assert await get_balance(client, auth_headers, destination["id"]) == Decimal("100.00")

    # The manual rates of a user are not used for another one
    assert (await _pair_rate(client, await create_user()))["rate"] is None


async def test_pair_rate_without_rates_is_null(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    rate = await _pair_rate(client, auth_headers)
    assert (rate["rate"], rate["rate_date"], rate["source"]) == (None, None, None)


@pytest.mark.parametrize(
    "params", [{"on": "0002-01-01"}, {"on": "x"}, {"base_currency": "EURO"}, {"quote_currency": "1"}]
)
async def test_pair_rate_refuses_invalid_input(
    client: AsyncClient, auth_headers: AuthHeaders, params: dict[str, str]
) -> None:
    query = {"base_currency": "EUR", "quote_currency": "USD", "on": "2024-06-10", **params}
    response = await client.get("/exchange-rates/pair", params=query, headers=auth_headers)
    assert response.status_code == 422
