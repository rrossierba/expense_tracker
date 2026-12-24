"""Registration, login and access to protected routes."""

import secrets

from httpx import AsyncClient

from src.core.config import settings


def _credentials() -> dict[str, str]:
    return {
        "email": f"flow-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }


async def test_register_login_and_profile_with_cookies(client: AsyncClient) -> None:
    credentials = _credentials()

    response = await client.post("/auth/register", json=credentials)
    assert response.status_code == 201
    assert "password" not in response.json()
    assert "password_hash" not in response.json()

    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200
    assert response.json()["email"] == credentials["email"]
    # Tokens travel only in HttpOnly cookies, never in the body
    assert "access_token" not in response.text
    assert "refresh_token" not in response.text

    # The cookie jar alone authenticates the next request
    response = await client.get("/auth/me")
    assert response.status_code == 200
    assert response.json()["email"] == credentials["email"]


async def test_duplicate_email_is_rejected(client: AsyncClient) -> None:
    credentials = _credentials()
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    assert (await client.post("/auth/register", json=credentials)).status_code == 409


async def test_wrong_password_and_unknown_email_get_the_same_answer(
    client: AsyncClient,
) -> None:
    credentials = _credentials()
    await client.post("/auth/register", json=credentials)

    wrong_password = await client.post(
        "/auth/login",
        json={"email": credentials["email"], "password": "not-the-password"},
    )
    unknown_email = await client.post(
        "/auth/login",
        json={"email": "nobody@example.com", "password": "not-the-password"},
    )
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()


async def test_protected_routes_require_a_valid_access_token(
    client: AsyncClient,
) -> None:
    assert (await client.get("/accounts")).status_code == 401
    response = await client.get(
        "/accounts", headers={"Authorization": "Bearer not-a-token"}
    )
    assert response.status_code == 401


async def test_refresh_token_cannot_be_used_as_access_token(
    client: AsyncClient,
) -> None:
    credentials = _credentials()
    await client.post("/auth/register", json=credentials)
    response = await client.post("/auth/login", json=credentials)
    refresh_token = response.cookies[settings.REFRESH_COOKIE_NAME]

    client.cookies.clear()
    response = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {refresh_token}"}
    )
    assert response.status_code == 401
