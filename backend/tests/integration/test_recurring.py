"""Recurring transactions: automatic creation, confirmation and skipping."""

from datetime import UTC, date, datetime
from decimal import Decimal

from dateutil.relativedelta import relativedelta
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.transactions.service import recurring_service
from tests.integration.helpers import AuthHeaders, create_account, get_balance

TODAY = datetime.now(UTC).date()


async def _create(client: AsyncClient, headers: AuthHeaders, **fields) -> dict:
    response = await client.post("/recurring-transactions", json=fields, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def _transactions(client: AsyncClient, headers: AuthHeaders) -> list[dict]:
    return (await client.get("/transactions", headers=headers)).json()


async def test_due_auto_items_are_created_with_catch_up(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="1000.00")
    start = TODAY - relativedelta(months=2)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="100.00",
        type="EXPENSE",
        frequency="MONTHLY",
        start_date=start.isoformat(),
        auto_create=True,
        payee="Affitto",
    )

    created = await recurring_service.process_due(db_session)
    assert created == 3  # two months ago, last month, this month
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("700.00")
    transactions = await _transactions(client, auth_headers)
    assert {tx["payee"] for tx in transactions} == {"Affitto"}

    listed = (await client.get("/recurring-transactions", headers=auth_headers)).json()
    assert listed[0]["id"] == item["id"]
    assert date.fromisoformat(listed[0]["next_execution_date"]) > TODAY

    # Running again creates nothing new
    assert await recurring_service.process_due(db_session) == 0


async def test_manual_items_wait_for_the_user(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="10.00",
        type="EXPENSE",
        frequency="WEEKLY",
        start_date=(TODAY - relativedelta(weeks=1)).isoformat(),
    )
    assert await recurring_service.process_due(db_session) == 0

    confirmed = await client.post(
        f"/recurring-transactions/{item['id']}/confirm", headers=auth_headers
    )
    assert confirmed.status_code == 201, confirmed.text
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("90.00")

    skipped = await client.post(
        f"/recurring-transactions/{item['id']}/skip", headers=auth_headers
    )
    assert skipped.status_code == 200
    assert date.fromisoformat(skipped.json()["next_execution_date"]) > TODAY
    assert len(await _transactions(client, auth_headers)) == 1

    not_due = await client.post(
        f"/recurring-transactions/{item['id']}/confirm", headers=auth_headers
    )
    assert not_due.status_code == 400


async def test_end_date_deactivates_the_item(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    start = TODAY - relativedelta(days=5)
    await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="1.00",
        type="EXPENSE",
        frequency="DAILY",
        start_date=start.isoformat(),
        end_date=(start + relativedelta(days=2)).isoformat(),
        auto_create=True,
    )
    assert await recurring_service.process_due(db_session) == 3
    listed = (await client.get("/recurring-transactions", headers=auth_headers)).json()
    assert listed[0]["is_active"] is False


async def test_invalid_items_are_refused(
    client: AsyncClient, create_user
) -> None:
    owner = await create_user()
    other = await create_user()
    account = await create_account(client, owner)
    base = {
        "account_id": account["id"],
        "amount": "10.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": TODAY.isoformat(),
    }

    custom = await client.post(
        "/recurring-transactions", json={**base, "frequency": "CUSTOM"}, headers=owner
    )
    transfer = await client.post(
        "/recurring-transactions", json={**base, "type": "TRANSFER"}, headers=owner
    )
    foreign_account = await client.post("/recurring-transactions", json=base, headers=other)
    bad_dates = await client.post(
        "/recurring-transactions",
        json={**base, "end_date": (TODAY - relativedelta(days=1)).isoformat()},
        headers=owner,
    )
    assert custom.status_code == 422
    assert transfer.status_code == 400
    assert foreign_account.status_code == 404
    assert bad_dates.status_code == 422

    item = await _create(client, owner, **base)
    response = await client.post(f"/recurring-transactions/{item['id']}/confirm", headers=other)
    assert response.status_code == 404
