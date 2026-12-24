"""Budgets and savings goals."""

from decimal import Decimal

from httpx import AsyncClient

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
