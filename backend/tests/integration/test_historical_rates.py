"""Amounts are converted at the rate of their day, and the ECB rates needed for
that are downloaded and loaded."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.periods import month_bounds, user_zone
from src.modules.auth.models import User
from src.modules.exchange_rates.models import ExchangeRate
from src.modules.exchange_rates.service import (
    ECB_HISTORY_URL,
    ECB_RECENT_URL,
    load_rate_book,
    store_ecb_rates,
    update_ecb_rates,
)
from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    set_now,
)

USD = "USD"


async def _get(client: AsyncClient, headers: AuthHeaders, path: str, **params: str) -> dict:
    response = await client.get(path, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_each_expense_uses_the_rate_of_its_day(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await store_ecb_rates(
        db_session,
        [
            (date(2025, 2, 28), USD, Decimal("1.25")),
            (date(2025, 3, 10), USD, Decimal("2")),
            (date(2025, 3, 31), USD, Decimal("4")),
        ],
    )
    account = await create_account(client, auth_headers, currency=USD)
    # The first is before any rate of the month: the last one of February
    for day in ("2025-03-02", "2025-03-10", "2025-03-12"):
        await create_transaction(
            client, auth_headers, account["id"], "100.00", date=f"{day}T12:00:00Z"
        )
    period = {"start_date": "2025-03-01T00:00:00Z", "end_date": "2025-03-31T23:59:59Z"}

    summary = await _get(client, auth_headers, "/analytics/summary", **period)
    breakdown = await _get(client, auth_headers, "/analytics/categories", **period)

    assert Decimal(summary["total_expense"]) == Decimal("180.00")  # 80 + 50 + 50
    assert Decimal(breakdown["total_expense"]) == Decimal("180.00")
    # The balance uses today's rate
    assert Decimal(summary["net_worth"]) == Decimal("-75.00")


async def test_the_day_is_in_the_time_zone_of_the_user(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await client.patch("/auth/me", json={"timezone": "Europe/Rome"}, headers=auth_headers)
    await store_ecb_rates(
        db_session,
        [(date(2025, 3, 10), USD, Decimal("2")), (date(2025, 3, 11), USD, Decimal("4"))],
    )
    account = await create_account(client, auth_headers, currency=USD)
    # 00:30 of the 11th in Rome
    await create_transaction(
        client, auth_headers, account["id"], "100.00", date="2025-03-10T23:30:00Z"
    )
    summary = await _get(
        client,
        auth_headers,
        "/analytics/summary",
        start_date="2025-03-01T00:00:00Z",
        end_date="2025-03-31T00:00:00Z",
    )
    assert Decimal(summary["total_expense"]) == Decimal("25.00")


async def test_every_view_shows_the_same_total(
    client: AsyncClient,
    auth_headers: AuthHeaders,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """With a different rate each day and amounts that do not convert to whole cents."""
    set_now(monkeypatch, datetime(2026, 6, 15, 12, tzinfo=UTC))
    start = month_bounds(user_zone("UTC"))[0]
    first = start.date()
    await store_ecb_rates(
        db_session,
        [(first + timedelta(days=i), USD, Decimal("1.1") + Decimal(i) / 7) for i in range(5)],
    )
    account = await create_account(client, auth_headers, currency=USD)
    for i in range(5):
        when = start + timedelta(days=i, hours=12)
        for amount in ("0.05", "3.33"):
            await create_transaction(
                client, auth_headers, account["id"], amount, date=when.isoformat()
            )
    budgets = []
    for period in ("MONTHLY", "YEARLY"):
        response = await client.post(
            "/budgets", json={"amount_limit": "100.00", "period": period}, headers=auth_headers
        )
        assert response.status_code == 201, response.text
        budgets.append(response.json()["spent_amount"])

    summary = await _get(client, auth_headers, "/analytics/summary")
    breakdown = await _get(client, auth_headers, "/analytics/categories")
    trend = await _get(client, auth_headers, "/analytics/trends", months="1")
    daily = await _get(client, auth_headers, "/analytics/daily")

    exact = sum(
        (Decimal("3.38") / (Decimal("1.1") + (Decimal(i) / 7).quantize(Decimal("1e-10"))))
        for i in range(5)
    )
    expected = Decimal(exact).quantize(Decimal("0.01"))
    totals = [
        summary["total_expense"],
        breakdown["total_expense"],
        trend["data"][0]["total_expense"],
        daily["total_expense"],
        *budgets,
    ]
    assert [Decimal(t) for t in totals] == [expected] * 6


async def test_only_the_rates_needed_are_loaded(
    auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    today = datetime.now(UTC).date()
    days = [today - timedelta(days=n) for n in (4000, 3000, 20, 1)]
    rates = [(day, USD, Decimal(i + 1)) for i, day in enumerate(days)]
    # No longer published: its last rate is still the one in force
    rates.append((days[0], "HRK", Decimal("7.5")))
    await store_ecb_rates(db_session, rates)
    user_id = (await db_session.execute(select(User.id))).scalars().first()
    assert user_id is not None
    book = await load_rate_book(
        db_session, user_id, {"EUR", USD, "HRK"}, today - timedelta(days=100)
    )
    assert book._ecb[USD].dates == days[1:]
    assert book._ecb["HRK"].dates == [days[0]]

    book = await load_rate_book(db_session, user_id, {"EUR", USD})
    assert book._ecb[USD].dates == days[3:]


@pytest.mark.parametrize(
    ("stored", "expected_url"),
    [
        ([], ECB_HISTORY_URL),
        ([5, 1], ECB_HISTORY_URL),  # downloaded before the history was
        ([10_000, 1], ECB_RECENT_URL),
        ([10_000, 60], ECB_RECENT_URL),
        ([10_000, 200], ECB_HISTORY_URL),  # off for longer than the recent file covers
    ],
)
async def test_missing_ecb_rates_are_downloaded(
    db_session: AsyncSession, stored: list[int], expected_url: str
) -> None:
    today = datetime.now(UTC).date()
    await store_ecb_rates(
        db_session, [(today - timedelta(days=n), USD, Decimal(1)) for n in stored]
    )
    requested: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        cubes = "".join(
            f'<Cube time="{today - timedelta(days=n)}"><Cube currency="USD" rate="2"/></Cube>'
            for n in (1, 2, 3)
        )
        return httpx.Response(200, text=f"<Envelope><Cube>{cubes}</Cube></Envelope>")

    async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as client:
        inserted = await update_ecb_rates(db_session, client)

    assert requested == [expected_url]
    assert inserted == (2 if 1 in stored else 3)
    count = await db_session.scalar(select(func.count()).select_from(ExchangeRate))
    assert count == len(stored) + inserted
