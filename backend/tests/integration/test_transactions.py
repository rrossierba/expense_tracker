"""Validation and updates of transactions."""

from decimal import Decimal

from httpx import AsyncClient

from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    get_balance,
    now_iso,
)


async def test_transfer_requires_a_different_destination_account(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    base = {"account_id": account["id"], "amount": "10.00", "date": now_iso()}

    response = await client.post(
        "/transactions", json={**base, "type": "TRANSFER"}, headers=auth_headers
    )
    assert response.status_code == 400

    response = await client.post(
        "/transactions",
        json={**base, "type": "TRANSFER", "destination_account_id": account["id"]},
        headers=auth_headers,
    )
    assert response.status_code == 400


async def test_amount_must_be_positive(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    response = await client.post(
        "/transactions",
        json={"account_id": account["id"], "amount": "-5.00", "date": now_iso()},
        headers=auth_headers,
    )
    assert response.status_code == 422


async def test_update_amount_changes_the_balance(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    tx = await create_transaction(client, auth_headers, account["id"], "30.00")

    response = await client.patch(
        f"/transactions/{tx['id']}", json={"amount": "45.00"}, headers=auth_headers
    )
    assert response.status_code == 200
    assert Decimal(str(response.json()["amount"])) == Decimal("45.00")
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("55.00")


async def test_update_replaces_tags(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    first = (
        await client.post("/tags", json={"name": "viaggi"}, headers=auth_headers)
    ).json()
    second = (
        await client.post("/tags", json={"name": "lavoro"}, headers=auth_headers)
    ).json()
    tx = await create_transaction(
        client, auth_headers, account["id"], "10.00", tag_ids=[first["id"]]
    )
    assert [tag["id"] for tag in tx["tags"]] == [first["id"]]

    response = await client.patch(
        f"/transactions/{tx['id']}",
        json={"tag_ids": [second["id"]]},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    assert [tag["id"] for tag in response.json()["tags"]] == [second["id"]]


async def test_update_without_tags_keeps_existing_tags(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    tag = (
        await client.post("/tags", json={"name": "casa"}, headers=auth_headers)
    ).json()
    tx = await create_transaction(
        client, auth_headers, account["id"], "10.00", tag_ids=[tag["id"]]
    )

    response = await client.patch(
        f"/transactions/{tx['id']}", json={"payee": "Negozio"}, headers=auth_headers
    )
    assert response.status_code == 200, response.text
    assert [t["id"] for t in response.json()["tags"]] == [tag["id"]]


async def test_changing_transfer_to_expense_clears_destination(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    source = await create_account(client, auth_headers, "A")
    destination = await create_account(client, auth_headers, "B")
    tx = await create_transaction(
        client,
        auth_headers,
        source["id"],
        "10.00",
        "TRANSFER",
        destination_account_id=destination["id"],
    )

    response = await client.patch(
        f"/transactions/{tx['id']}", json={"type": "EXPENSE"}, headers=auth_headers
    )
    assert response.status_code == 200
    assert response.json()["destination_account_id"] is None


async def test_destination_account_is_rejected_for_non_transfers(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    source = await create_account(client, auth_headers, "A")
    destination = await create_account(client, auth_headers, "B")

    response = await client.post(
        "/transactions",
        json={
            "account_id": source["id"],
            "destination_account_id": destination["id"],
            "amount": "10.00",
            "type": "EXPENSE",
            "date": now_iso(),
        },
        headers=auth_headers,
    )
    assert response.status_code == 400
