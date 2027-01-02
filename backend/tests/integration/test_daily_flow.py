"""The current month day by day: daily totals and upcoming recurring transactions.

Most tests call the service with a fixed `now`, 15 June 2026, so the days left
in the month do not depend on when they run.
"""

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.analytics.schemas import DailyFlowResponse
from src.modules.analytics.service import analytics_service
from src.modules.auth.models import User
from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    set_now,
)

NOW = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)


async def _daily(
    client: AsyncClient, headers: AuthHeaders, db: AsyncSession, now: datetime = NOW
) -> DailyFlowResponse:
    user_id = (await client.get("/auth/me", headers=headers)).json()["id"]
    user = await db.get_one(User, user_id)
    return await analytics_service.get_daily_flow(db, user, now=now)


async def _recurring(
    client: AsyncClient, headers: AuthHeaders, account_id: str, start: str, **fields
) -> dict:
    payload = {
        "account_id": account_id,
        "amount": "10.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": start,
        **fields,
    }
    response = await client.post("/recurring-transactions", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def _dollar_rate(client: AsyncClient, headers: AuthHeaders) -> None:
    """Save a manual rate of 0.9 EUR for 1 USD."""
    response = await client.post(
        "/exchange-rates/manual",
        json={
            "base_currency": "USD",
            "quote_currency": "EUR",
            "rate": "0.9",
            "rate_date": "2026-06-01",
        },
        headers=headers,
    )
    assert response.status_code in (200, 201), response.text


def _dates(flow: DailyFlowResponse) -> list[tuple[int, int]]:
    """(due day, expected day) of the upcoming occurrences, all in June."""
    assert {(o.due_date.month, o.expected_date.month) for o in flow.upcoming} <= {(6, 6)}
    return [(o.due_date.day, o.expected_date.day) for o in flow.upcoming]


async def test_days_follow_the_user_time_zone(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await client.patch("/auth/me", json={"timezone": "Europe/Rome"}, headers=auth_headers)
    account = await create_account(client, auth_headers)
    for when, amount in [
        ("2026-05-31T21:30:00Z", "1.00"),  # 31 May in Rome
        ("2026-05-31T22:30:00Z", "2.00"),  # 1 June in Rome
        ("2026-06-10T22:30:00Z", "4.00"),  # 11 June in Rome
        ("2026-06-30T22:30:00Z", "8.00"),  # 1 July in Rome
    ]:
        await create_transaction(client, auth_headers, account["id"], amount, date=when)
    await create_transaction(
        client, auth_headers, account["id"], "50.00", "INCOME", date="2026-06-11T10:00:00Z"
    )

    flow = await _daily(client, auth_headers, db_session)
    assert [day.date.day for day in flow.days] == list(range(1, 31))
    assert {d.date.day: (d.income, d.expense) for d in flow.days if d.income or d.expense} == {
        1: (Decimal(0), Decimal("2.00")),
        11: (Decimal("50.00"), Decimal("4.00")),
    }
    assert (flow.total_income, flow.total_expense) == (Decimal("50.00"), Decimal("6.00"))

    # 23:30 UTC on 15 June is already the 16th in Rome
    late = await _daily(client, auth_headers, db_session, NOW.replace(hour=23, minute=30))
    assert late.today == date(2026, 6, 16)


async def test_every_occurrence_left_in_the_month_counts(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers)
    await create_transaction(
        client, auth_headers, account["id"], "100.00", "INCOME", date="2026-06-02T10:00:00Z"
    )
    await create_transaction(client, auth_headers, account["id"], "30.00", date="2026-06-03T10:00:00Z")
    await _recurring(client, auth_headers, account["id"], "2026-06-16", frequency="WEEKLY", payee="Corso")
    await _recurring(client, auth_headers, account["id"], "2026-06-27", amount="500.00", type="INCOME")

    flow = await _daily(client, auth_headers, db_session)
    assert _dates(flow) == [(16, 16), (23, 23), (27, 27), (30, 30)]
    assert flow.upcoming[0].payee == "Corso"
    assert (flow.upcoming_income, flow.upcoming_expense) == (Decimal("500.00"), Decimal("30.00"))
    # 100 - 30 recorded, + 500 - 30 expected
    assert flow.projected_net == Decimal("540.00")


async def test_overdue_occurrences_of_the_month_are_expected_today(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers)
    # Never confirmed since 20 May. Those of May would be dated in May, so only
    # the ones from 3 June on belong to this month
    await _recurring(client, auth_headers, account["id"], "2026-05-20", frequency="WEEKLY")

    flow = await _daily(client, auth_headers, db_session)
    assert _dates(flow) == [(3, 15), (10, 15), (17, 17), (24, 24)]


async def test_items_that_will_not_be_recorded_are_left_out(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers)
    other = await create_account(client, auth_headers, name="Altro")
    paused = await _recurring(client, auth_headers, account["id"], "2026-06-20")
    response = await client.patch(
        f"/recurring-transactions/{paused['id']}", json={"is_active": False}, headers=auth_headers
    )
    assert response.status_code == 200, response.text
    await _recurring(
        client, auth_headers, account["id"], "2026-06-20",
        type="TRANSFER", destination_account_id=other["id"],
    )
    # Ends on the 24th, so the occurrence of the 27th does not count
    await _recurring(
        client, auth_headers, account["id"], "2026-06-20", frequency="WEEKLY", end_date="2026-06-24"
    )

    flow = await _daily(client, auth_headers, db_session)
    assert _dates(flow) == [(20, 20)]


async def test_currencies_without_a_rate_are_reported(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    dollars = await create_account(client, auth_headers, currency="USD")
    await create_transaction(client, auth_headers, dollars["id"], "5.00", date="2026-06-02T10:00:00Z")
    await _recurring(client, auth_headers, dollars["id"], "2026-06-20")

    flow = await _daily(client, auth_headers, db_session)
    assert flow.unconverted_currencies == ["USD"]
    assert flow.upcoming == []
    assert flow.projected_net == 0

    await _dollar_rate(client, auth_headers)
    converted = await _daily(client, auth_headers, db_session)
    assert converted.unconverted_currencies == []
    assert converted.total_expense == Decimal("4.50")
    assert converted.upcoming_expense == Decimal("9.00")


async def test_totals_are_the_same_as_in_the_summary(
    client: AsyncClient, auth_headers: AuthHeaders, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_now(monkeypatch, NOW)
    dollars = await create_account(client, auth_headers, currency="USD")
    euros = await create_account(client, auth_headers)
    await _dollar_rate(client, auth_headers)
    # 0.05 USD is 0.045 EUR: adding up the rounded days would give 0.08
    for day in (10, 11):
        when = NOW.replace(day=day).isoformat()
        await create_transaction(client, auth_headers, dollars["id"], "0.05", date=when)
    await create_transaction(
        client, auth_headers, euros["id"], "20.00", "INCOME", date=NOW.isoformat()
    )

    summary = (await client.get("/analytics/summary", headers=auth_headers)).json()
    daily = (await client.get("/analytics/daily", headers=auth_headers)).json()
    assert Decimal(daily["total_expense"]) == Decimal("0.09")
    for field in ("total_income", "total_expense"):
        assert daily[field] == summary[field]


async def test_other_users_data_is_not_included(client: AsyncClient, create_user) -> None:
    owner = await create_user()
    other = await create_user()
    account = await create_account(client, owner)
    await create_transaction(client, owner, account["id"], "5.00")
    await _recurring(client, owner, account["id"], datetime.now(UTC).date().isoformat())

    mine = (await client.get("/analytics/daily", headers=owner)).json()
    assert Decimal(mine["total_expense"]) == Decimal("5.00")
    assert len(mine["upcoming"]) == 1
    theirs = (await client.get("/analytics/daily", headers=other)).json()
    assert Decimal(theirs["total_expense"]) == 0
    assert theirs["upcoming"] == []


async def test_daily_flow_requires_a_session(client: AsyncClient) -> None:
    assert (await client.get("/analytics/daily")).status_code == 401
