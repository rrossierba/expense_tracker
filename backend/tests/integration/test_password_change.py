"""Password policy at registration, and changing the password."""

import secrets

import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME
from src.core.password_policy import is_common_password

ACCESS = settings.ACCESS_COOKIE_NAME
REFRESH = settings.REFRESH_COOKIE_NAME


def _credentials() -> dict[str, str]:
    return {
        "email": f"pwd-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }


async def _login(client: AsyncClient, credentials: dict[str, str]) -> dict[str, str]:
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200, response.text
    return {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]}


async def _register_and_login(client: AsyncClient) -> tuple[dict[str, str], dict[str, str]]:
    credentials = _credentials()
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    return credentials, await _login(client, credentials)


# ------------------------------------------------------------------------------
# Policy
# ------------------------------------------------------------------------------
def test_common_passwords_are_recognized_without_regard_to_case() -> None:
    assert is_common_password("password123")
    assert is_common_password("PassWord123")
    assert not is_common_password(secrets.token_urlsafe(16))


@pytest.mark.parametrize("password", ["password123", "Qwertyuiop"])
async def test_registration_refuses_common_passwords(client: AsyncClient, password: str) -> None:
    credentials = {**_credentials(), "password": password}
    response = await client.post("/auth/register", json=credentials)
    assert response.status_code == 400
    assert response.json()["detail"] == "This password is too common, choose another one"


async def test_registration_refuses_the_email_as_password(client: AsyncClient) -> None:
    email = f"Pwd-{secrets.token_hex(6)}@example.com"
    response = await client.post(
        "/auth/register", json={"email": email, "password": email.lower()}
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "The password cannot be the email address"


# ------------------------------------------------------------------------------
# Changing the password
# ------------------------------------------------------------------------------
async def test_change_password(client: AsyncClient, security_events) -> None:
    credentials, csrf = await _register_and_login(client)
    new_password = secrets.token_urlsafe(16)

    response = await client.post(
        "/auth/password",
        json={"current_password": credentials["password"], "new_password": new_password},
        headers=csrf,
    )
    assert response.status_code == 204, response.text

    client.cookies.clear()
    assert (await client.post("/auth/login", json=credentials)).status_code == 401
    await _login(client, {**credentials, "password": new_password})

    (event,) = security_events.named("password_changed")
    assert event["user_id"] == (await client.get("/auth/me")).json()["id"]
    for line in security_events.lines:
        assert credentials["password"] not in line
        assert new_password not in line


async def test_change_password_logs_out_the_other_sessions(client: AsyncClient) -> None:
    credentials, other_csrf = await _register_and_login(client)
    other_access, other_refresh = client.cookies[ACCESS], client.cookies[REFRESH]
    csrf = await _login(client, credentials)  # the current session
    current_access = client.cookies[ACCESS]

    response = await client.post(
        "/auth/password",
        json={
            "current_password": credentials["password"],
            "new_password": secrets.token_urlsafe(16),
        },
        headers=csrf,
    )
    assert response.status_code == 204

    me = await client.get("/auth/me", headers={"Authorization": f"Bearer {other_access}"})
    assert me.status_code == 401
    me = await client.get("/auth/me", headers={"Authorization": f"Bearer {current_access}"})
    assert me.status_code == 200
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204

    client.cookies.clear()
    client.cookies.set(REFRESH, other_refresh, path=settings.REFRESH_COOKIE_PATH)
    assert (await client.post("/auth/refresh", headers=other_csrf)).status_code == 401


@pytest.mark.parametrize(
    ("change", "detail"),
    [
        ({"current_password": "wrong-password-0"}, "Incorrect password"),
        ({"new_password": "SAME"}, "The new password must be different from the current one"),
        ({"new_password": "Password123"}, "This password is too common, choose another one"),
    ],
)
async def test_change_password_refusals(
    client: AsyncClient, change: dict[str, str], detail: str
) -> None:
    credentials, csrf = await _register_and_login(client)
    body = {"current_password": credentials["password"], "new_password": secrets.token_urlsafe(16)}
    body.update(change)
    if body["new_password"] == "SAME":
        body["new_password"] = credentials["password"]

    response = await client.post("/auth/password", json=body, headers=csrf)
    assert response.status_code == 400
    assert response.json()["detail"] == detail

    # The password is unchanged
    client.cookies.clear()
    await _login(client, credentials)


async def test_change_password_refuses_short_passwords(client: AsyncClient) -> None:
    credentials, csrf = await _register_and_login(client)
    response = await client.post(
        "/auth/password",
        json={"current_password": credentials["password"], "new_password": "short1"},
        headers=csrf,
    )
    assert response.status_code == 422


async def test_wrong_current_passwords_are_rate_limited(client: AsyncClient) -> None:
    credentials, csrf = await _register_and_login(client)
    body = {"current_password": "wrong-password-0", "new_password": secrets.token_urlsafe(16)}
    for _ in range(settings.TWO_FACTOR_MAX_FAILURES):
        assert (await client.post("/auth/password", json=body, headers=csrf)).status_code == 400

    body["current_password"] = credentials["password"]
    response = await client.post("/auth/password", json=body, headers=csrf)
    assert response.status_code == 429


async def test_change_password_needs_a_session_and_the_csrf_token(client: AsyncClient) -> None:
    credentials, _ = await _register_and_login(client)
    body = {"current_password": credentials["password"], "new_password": secrets.token_urlsafe(16)}
    assert (await client.post("/auth/password", json=body)).status_code == 403
    client.cookies.clear()
    assert (await client.post("/auth/password", json=body)).status_code == 401
