"""Deleting an account with all its data, and resetting a forgotten password."""

import secrets
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME
from src.core.database import Base
from src.core.exceptions import BadRequestException, NotFoundException
from src.modules.auth.models import User
from src.modules.auth.service import auth_service
from tests.integration.helpers import create_account, create_transaction

Credentials = dict[str, str]


async def _register_and_login(client: AsyncClient) -> tuple[Credentials, dict[str, str]]:
    credentials = {
        "email": f"del-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200, response.text
    return credentials, {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]}


async def _post(client: AsyncClient, csrf: dict[str, str], path: str, **body: Any) -> dict:
    response = await client.post(path, json=body, headers=csrf)
    assert response.status_code == 201, response.text
    return response.json()


async def _fill(client: AsyncClient, csrf: dict[str, str]) -> None:
    """Something of the user in every table that can hold it."""
    account = await create_account(client, csrf)
    other = await create_account(client, csrf, name="Altro", currency="USD")
    parent = await _post(client, csrf, "/categories", name="Casa", type="EXPENSE")
    child = await _post(
        client, csrf, "/categories", name="Luce", type="EXPENSE", parent_id=parent["id"]
    )
    tag = await _post(client, csrf, "/tags", name="Viaggio")
    await create_transaction(
        client, csrf, account["id"], "5.00", category_id=child["id"], tag_ids=[tag["id"]]
    )
    await create_transaction(
        client,
        csrf,
        account["id"],
        "7.00",
        "TRANSFER",
        destination_account_id=other["id"],
        exchange_rate="1.1",
    )
    await _post(
        client,
        csrf,
        "/recurring-transactions",
        account_id=account["id"],
        amount="9.00",
        type="EXPENSE",
        frequency="MONTHLY",
        start_date="2099-01-01",
    )
    await _post(
        client, csrf, "/budgets", category_id=parent["id"], amount_limit="50", period="MONTHLY"
    )
    await _post(client, csrf, "/savings-goals", name="Fondo", target_amount="100")
    await _post(
        client,
        csrf,
        "/exchange-rates/manual",
        base_currency="USD",
        quote_currency="EUR",
        rate="0.9",
        rate_date="2026-01-01",
    )


async def _rows(db: AsyncSession) -> dict[str, int]:
    """How many rows each table has."""
    return {
        table.name: await db.scalar(select(func.count()).select_from(table)) or 0
        for table in Base.metadata.sorted_tables
    }


async def test_deleting_an_account_leaves_nothing_behind(
    client: AsyncClient, db_session: AsyncSession, security_events
) -> None:
    # Another user, whose data must stay
    _, other_csrf = await _register_and_login(client)
    await _fill(client, other_csrf)
    client.cookies.clear()
    before = await _rows(db_session)

    credentials, csrf = await _register_and_login(client)
    await _fill(client, csrf)
    filled = await _rows(db_session)
    # If a table with data of the users is added, _fill must cover it
    unused = {"recovery_codes"}
    assert {name for name in filled if filled[name] == before[name]} <= unused

    response = await client.post(
        "/auth/delete-account", json={"password": credentials["password"]}, headers=csrf
    )
    assert response.status_code == 204, response.text
    assert await _rows(db_session) == before
    assert settings.ACCESS_COOKIE_NAME not in client.cookies
    assert settings.REFRESH_COOKIE_NAME not in client.cookies
    assert len(security_events.named("account_deleted")) == 1

    # The same answer as for an email never registered, which can be used again
    assert (await client.post("/auth/login", json=credentials)).status_code == 401
    assert (await client.post("/auth/register", json=credentials)).status_code == 201


async def test_deleting_an_account_ends_its_other_sessions(client: AsyncClient) -> None:
    credentials, csrf = await _register_and_login(client)
    stolen = client.cookies[settings.ACCESS_COOKIE_NAME]
    await client.post(
        "/auth/delete-account", json={"password": credentials["password"]}, headers=csrf
    )
    client.cookies.clear()
    response = await client.get("/auth/me", headers={"Authorization": f"Bearer {stolen}"})
    assert response.status_code == 401


async def test_deletion_refusals(client: AsyncClient) -> None:
    credentials, csrf = await _register_and_login(client)
    wrong = await client.post(
        "/auth/delete-account", json={"password": "wrong-password"}, headers=csrf
    )
    assert wrong.status_code == 400
    assert wrong.json()["detail"] == "Incorrect password"
    without_csrf = await client.post(
        "/auth/delete-account", json={"password": credentials["password"]}
    )
    assert without_csrf.status_code == 403
    assert (await client.get("/auth/me")).status_code == 200


# ------------------------------------------------------------------------------
# Reset from the server
# ------------------------------------------------------------------------------
async def test_reset_password_replaces_it_and_closes_the_sessions(
    client: AsyncClient, db_session: AsyncSession, security_events
) -> None:
    credentials, _ = await _register_and_login(client)
    new_password = secrets.token_urlsafe(16)
    await auth_service.reset_password(db_session, credentials["email"].upper(), new_password)

    assert (await client.get("/auth/me")).status_code == 401
    client.cookies.clear()
    assert (await client.post("/auth/login", json=credentials)).status_code == 401
    renewed = {**credentials, "password": new_password}
    assert (await client.post("/auth/login", json=renewed)).status_code == 200
    assert len(security_events.named("password_reset")) == 1


@pytest.mark.parametrize("password", ["short", "password123", "x" * 129])
async def test_reset_password_applies_the_policy(
    client: AsyncClient, db_session: AsyncSession, password: str
) -> None:
    credentials, _ = await _register_and_login(client)
    with pytest.raises(BadRequestException):
        await auth_service.reset_password(db_session, credentials["email"], password)
    assert (await client.get("/auth/me")).status_code == 200


async def test_reset_password_of_an_unknown_email(db_session: AsyncSession) -> None:
    with pytest.raises(NotFoundException):
        await auth_service.reset_password(
            db_session, "nobody@example.com", secrets.token_urlsafe(16)
        )
    assert await db_session.scalar(select(User).where(User.email == "nobody@example.com")) is None
