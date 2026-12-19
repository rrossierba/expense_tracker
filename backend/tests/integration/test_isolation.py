"""A user must never read or change another user's data (IDOR protection)."""

from collections.abc import Awaitable, Callable

from httpx import AsyncClient

from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    now_iso,
)


async def test_other_users_account_and_transaction_are_not_found(
    client: AsyncClient,
    create_user: Callable[[], Awaitable[AuthHeaders]],
) -> None:
    owner = await create_user()
    intruder = await create_user()
    account = await create_account(client, owner, initial_balance="100.00")
    tx = await create_transaction(client, owner, account["id"], "10.00")

    assert (await client.get(f"/accounts/{account['id']}", headers=intruder)).status_code == 404
    assert (await client.get(f"/transactions/{tx['id']}", headers=intruder)).status_code == 404
    response = await client.patch(
        f"/transactions/{tx['id']}", json={"amount": "1.00"}, headers=intruder
    )
    assert response.status_code == 404
    response = await client.delete(f"/transactions/{tx['id']}", headers=intruder)
    assert response.status_code == 404


async def test_cannot_record_transactions_on_another_users_account(
    client: AsyncClient,
    create_user: Callable[[], Awaitable[AuthHeaders]],
) -> None:
    owner = await create_user()
    intruder = await create_user()
    victim_account = await create_account(client, owner)
    own_account = await create_account(client, intruder)

    response = await client.post(
        "/transactions",
        json={"account_id": victim_account["id"], "amount": "10.00", "date": now_iso()},
        headers=intruder,
    )
    assert response.status_code == 404

    # Transfer into someone else's account
    response = await client.post(
        "/transactions",
        json={
            "account_id": own_account["id"],
            "destination_account_id": victim_account["id"],
            "amount": "10.00",
            "type": "TRANSFER",
            "date": now_iso(),
        },
        headers=intruder,
    )
    assert response.status_code == 404


async def test_lists_only_contain_own_data(
    client: AsyncClient,
    create_user: Callable[[], Awaitable[AuthHeaders]],
) -> None:
    owner = await create_user()
    other = await create_user()
    account = await create_account(client, owner)
    await create_transaction(client, owner, account["id"], "10.00")

    assert (await client.get("/accounts", headers=other)).json() == []
    assert (await client.get("/transactions", headers=other)).json() == []


async def test_other_users_tags_are_rejected(
    client: AsyncClient,
    create_user: Callable[[], Awaitable[AuthHeaders]],
) -> None:
    owner = await create_user()
    intruder = await create_user()
    tag = (await client.post("/tags", json={"name": "privato"}, headers=owner)).json()
    account = await create_account(client, intruder)

    response = await client.post(
        "/transactions",
        json={
            "account_id": account["id"],
            "amount": "10.00",
            "date": now_iso(),
            "tag_ids": [tag["id"]],
        },
        headers=intruder,
    )
    assert response.status_code in (400, 404)
