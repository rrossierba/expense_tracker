"""User time zone, subcategories and query counts of the analytics."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.periods import month_bounds, user_zone
from tests.integration.helpers import AuthHeaders, create_account, create_transaction


async def test_profile_time_zone_and_currency_can_be_changed(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    response = await client.patch(
        "/auth/me",
        json={"timezone": "Europe/Rome", "base_currency": "usd"},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["timezone"] == "Europe/Rome"
    assert response.json()["base_currency"] == "USD"

    invalid = await client.patch(
        "/auth/me", json={"timezone": "Mars/Olympus"}, headers=auth_headers
    )
    assert invalid.status_code == 422


async def test_current_month_follows_the_user_time_zone(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    # The local month started this many hours before the UTC month (Tonga, UTC+13)
    await client.patch(
        "/auth/me", json={"timezone": "Pacific/Tongatapu"}, headers=auth_headers
    )
    account = await create_account(client, auth_headers, initial_balance="100.00")
    local_start, _ = month_bounds(user_zone("Pacific/Tongatapu"))
    # 30 minutes after local midnight of the 1st: still the previous month in UTC
    inside = local_start + timedelta(minutes=30)
    before = local_start - timedelta(minutes=30)
    await create_transaction(client, auth_headers, account["id"], "7.00", date=inside.isoformat())
    await create_transaction(client, auth_headers, account["id"], "100.00", date=before.isoformat())

    summary = (await client.get("/analytics/summary", headers=auth_headers)).json()
    assert Decimal(summary["total_expense"]) == Decimal("7.00")
    trend = (await client.get("/analytics/trends?months=2", headers=auth_headers)).json()
    assert [Decimal(m["total_expense"]) for m in trend["data"]] == [
        Decimal("100.00"),
        Decimal("7.00"),
    ]


async def test_subcategories_count_towards_the_parent(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="500.00")
    food = (await client.post("/categories", json={"name": "Cibo"}, headers=auth_headers)).json()
    restaurants = (
        await client.post(
            "/categories",
            json={"name": "Ristoranti", "parent_id": food["id"]},
            headers=auth_headers,
        )
    ).json()
    await client.post(
        "/budgets", json={"category_id": food["id"], "amount_limit": "100.00"}, headers=auth_headers
    )
    await create_transaction(client, auth_headers, account["id"], "20.00", category_id=food["id"])
    await create_transaction(client, auth_headers, account["id"], "30.00", category_id=restaurants["id"])

    budgets = (await client.get("/budgets", headers=auth_headers)).json()
    assert Decimal(budgets[0]["spent_amount"]) == Decimal("50.00")

    breakdown = (await client.get("/analytics/categories", headers=auth_headers)).json()
    assert [(b["category_name"], Decimal(b["total"])) for b in breakdown["breakdown"]] == [
        ("Cibo", Decimal("50.00"))
    ]

    listed = (
        await client.get(f"/transactions?category_id={food['id']}", headers=auth_headers)
    ).json()
    assert len(listed) == 2


async def test_budget_on_another_users_category_is_refused(
    client: AsyncClient, create_user
) -> None:
    owner = await create_user()
    other = await create_user()
    category = (await client.post("/categories", json={"name": "Mia"}, headers=owner)).json()
    response = await client.post(
        "/budgets", json={"category_id": category["id"], "amount_limit": "10.00"}, headers=other
    )
    assert response.status_code == 404


async def _count_queries(db_session: AsyncSession, client: AsyncClient, url: str, headers) -> int:
    count = 0

    def before_execute(*_args) -> None:
        nonlocal count
        count += 1

    engine = db_session.bind.engine.sync_engine
    event.listen(engine, "before_cursor_execute", before_execute)
    try:
        response = await client.get(url, headers=headers)
        assert response.status_code == 200, response.text
    finally:
        event.remove(engine, "before_cursor_execute", before_execute)
    return count


async def test_analytics_run_a_fixed_number_of_queries(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="1000.00")
    await client.post("/budgets", json={"amount_limit": "100.00"}, headers=auth_headers)
    urls = ["/analytics/summary", "/analytics/categories", "/analytics/trends?months=12", "/analytics/daily", "/budgets"]

    async def add_categorised_expense(name: str) -> None:
        category = (await client.post("/categories", json={"name": name}, headers=auth_headers)).json()
        await client.post(
            "/budgets", json={"category_id": category["id"], "amount_limit": "50.00"}, headers=auth_headers
        )
        await create_transaction(client, auth_headers, account["id"], "1.00", category_id=category["id"])
        recurring = await client.post(
            "/recurring-transactions",
            json={
                "account_id": account["id"],
                "amount": "1.00",
                "type": "EXPENSE",
                "frequency": "DAILY",
                "start_date": datetime.now(UTC).date().isoformat(),
            },
            headers=auth_headers,
        )
        assert recurring.status_code == 201, recurring.text

    await add_categorised_expense("C0")
    before = [await _count_queries(db_session, client, url, auth_headers) for url in urls]
    for i in range(1, 6):
        await add_categorised_expense(f"C{i}")
    after = [await _count_queries(db_session, client, url, auth_headers) for url in urls]
    assert before == after
