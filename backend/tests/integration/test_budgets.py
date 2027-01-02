"""Budgets and savings goals."""

from datetime import date
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.exchange_rates.service import store_ecb_rates
from tests.integration.helpers import AuthHeaders, create_account, create_transaction


async def test_budget_reports_spending_of_the_current_period(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="500.00")
    food = (
        await client.post("/categories", json={"name": "Spesa"}, headers=auth_headers)
    ).json()
    other = (
        await client.post("/categories", json={"name": "Svago"}, headers=auth_headers)
    ).json()

    response = await client.post(
        "/budgets",
        json={"category_id": food["id"], "amount_limit": "200.00"},
        headers=auth_headers,
    )
    assert response.status_code == 201, response.text

    await create_transaction(
        client, auth_headers, account["id"], "50.00", category_id=food["id"]
    )
    await create_transaction(
        client, auth_headers, account["id"], "30.00", category_id=other["id"]
    )
    # Income in the same category does not count as spending
    await create_transaction(
        client, auth_headers, account["id"], "99.00", "INCOME", category_id=food["id"]
    )

    response = await client.get("/budgets", headers=auth_headers)
    assert response.status_code == 200
    [budget] = response.json()
    assert Decimal(str(budget["spent_amount"])) == Decimal("50.00")
    assert Decimal(str(budget["remaining_amount"])) == Decimal("150.00")
    assert budget["usage_percentage"] == 25.0


async def test_savings_goal_withdraw_cannot_exceed_balance(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    response = await client.post(
        "/savings-goals",
        json={"name": "Vacanze", "target_amount": "1000.00"},
        headers=auth_headers,
    )
    assert response.status_code == 201, response.text
    goal_id = response.json()["id"]

    response = await client.post(
        f"/savings-goals/{goal_id}/deposit", json={"amount": "100.00"}, headers=auth_headers
    )
    assert response.status_code == 200, response.text

    response = await client.post(
        f"/savings-goals/{goal_id}/withdraw", json={"amount": "150.00"}, headers=auth_headers
    )
    assert response.status_code == 400


async def test_budget_can_be_updated(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    created = await client.post(
        "/budgets", json={"amount_limit": "100.00"}, headers=auth_headers
    )
    budget_id = created.json()["id"]

    response = await client.patch(
        f"/budgets/{budget_id}",
        json={"amount_limit": "250.00", "period": "YEARLY"},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    assert Decimal(response.json()["amount_limit"]) == Decimal("250.00")
    assert response.json()["period"] == "YEARLY"


async def _plan(client: AsyncClient, headers: AuthHeaders, limit: str, target: str) -> None:
    """Create a budget of `limit` and a goal of `target` with 250.00 set aside."""
    budget = await client.post("/budgets", json={"amount_limit": limit}, headers=headers)
    assert budget.status_code == 201, budget.text
    goal = await client.post(
        "/savings-goals", json={"name": "Vacanza", "target_amount": target}, headers=headers
    )
    assert goal.status_code == 201, goal.text
    deposit = await client.post(
        f"/savings-goals/{goal.json()['id']}/deposit", json={"amount": "250.00"}, headers=headers
    )
    assert deposit.status_code == 200, deposit.text


async def _planned(client: AsyncClient, headers: AuthHeaders) -> tuple[Decimal, ...]:
    """Budget limit, goal target and amount set aside."""
    budget = (await client.get("/budgets", headers=headers)).json()[0]
    goal = (await client.get("/savings-goals", headers=headers)).json()[0]
    return tuple(
        Decimal(value)
        for value in (budget["amount_limit"], goal["target_amount"], goal["current_amount"])
    )


async def test_a_new_base_currency_converts_budgets_and_goals(
    client: AsyncClient, create_user, db_session: AsyncSession
) -> None:
    await store_ecb_rates(db_session, [(date(2020, 1, 2), "JPY", Decimal("160"))])
    headers, other = await create_user(), await create_user()
    await _plan(client, headers, "500.00", "1000.00")
    await _plan(client, other, "500.00", "1000.00")

    # The second request finds JPY already, and converts nothing
    for _ in range(2):
        response = await client.patch(
            "/auth/me", json={"base_currency": "JPY"}, headers=headers
        )
        assert response.status_code == 200, response.text
        assert await _planned(client, headers) == (80000, 160000, 40000)
    assert await _planned(client, other) == (500, 1000, 250)


async def test_the_base_currency_stays_without_a_rate_to_convert(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    # Nothing to convert: no rate needed
    for currency in ("CHF", "EUR"):
        response = await client.patch(
            "/auth/me", json={"base_currency": currency}, headers=auth_headers
        )
        assert response.status_code == 200, response.text

    await _plan(client, auth_headers, "500.00", "1000.00")
    refused = await client.patch(
        "/auth/me",
        json={"base_currency": "CHF", "timezone": "Europe/Rome"},
        headers=auth_headers,
    )
    assert refused.status_code == 400
    profile = (await client.get("/auth/me", headers=auth_headers)).json()
    assert (profile["base_currency"], profile["timezone"]) == ("EUR", "UTC")
    assert await _planned(client, auth_headers) == (500, 1000, 250)


async def test_converted_limits_stay_above_zero_and_storable(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    await store_ecb_rates(db_session, [(date(2020, 1, 2), "IDR", Decimal("19000"))])
    budget = await client.post(
        "/budgets", json={"amount_limit": "999999999999.99"}, headers=auth_headers
    )
    refused = await client.patch(
        "/auth/me", json={"base_currency": "IDR"}, headers=auth_headers
    )
    assert refused.status_code == 400

    await client.delete(f"/budgets/{budget.json()['id']}", headers=auth_headers)
    await client.patch("/auth/me", json={"base_currency": "IDR"}, headers=auth_headers)
    await client.post("/budgets", json={"amount_limit": "1.00"}, headers=auth_headers)
    response = await client.patch(
        "/auth/me", json={"base_currency": "EUR"}, headers=auth_headers
    )
    assert response.status_code == 200, response.text
    budgets = await client.get("/budgets", headers=auth_headers)
    assert Decimal(budgets.json()[0]["amount_limit"]) == Decimal("0.01")
