"""Session cookies, refresh token rotation and revocation, CSRF origin check."""

import secrets

import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME

ACCESS = settings.ACCESS_COOKIE_NAME
REFRESH = settings.REFRESH_COOKIE_NAME


async def _login(client: AsyncClient) -> dict[str, str]:
    """Log in with the cookie jar; return the CSRF header of the session."""
    credentials = {
        "email": f"session-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200
    return {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]}


async def _refresh_with(client: AsyncClient, refresh_token: str) -> int:
    """Send a specific refresh token, as an attacker holding a copy would
    (with a valid CSRF token, so only the refresh logic is under test)."""
    client.cookies.clear()
    client.cookies.set(REFRESH, refresh_token, path=settings.REFRESH_COOKIE_PATH)
    csrf = (await client.get("/auth/csrf")).json()["csrf_token"]
    return (
        await client.post("/auth/refresh", headers={CSRF_HEADER_NAME: csrf})
    ).status_code


async def test_session_cookies_are_httponly_secure_and_scoped(
    client: AsyncClient,
) -> None:
    csrf = await _login(client)
    response = await client.post("/auth/refresh", headers=csrf)
    assert response.status_code == 204

    set_cookies = response.headers.get_list("set-cookie")
    access = next(c for c in set_cookies if c.startswith(f"{ACCESS}="))
    refresh = next(c for c in set_cookies if c.startswith(f"{REFRESH}="))
    for cookie in (access, refresh):
        assert "HttpOnly" in cookie
        assert "Secure" in cookie
        assert "SameSite=lax" in cookie
    assert "Path=/;" in access or access.endswith("Path=/")
    assert f"Path={settings.REFRESH_COOKIE_PATH}" in refresh


async def test_refresh_rotates_the_refresh_token(client: AsyncClient) -> None:
    csrf = await _login(client)
    first = client.cookies[REFRESH]

    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204
    second = client.cookies[REFRESH]
    assert second != first
    assert (await client.get("/auth/me")).status_code == 200


async def test_reusing_a_rotated_token_revokes_the_whole_session(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "REFRESH_TOKEN_REUSE_GRACE_SECONDS", 0)
    csrf = await _login(client)
    stolen = client.cookies[REFRESH]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204
    legitimate = client.cookies[REFRESH]

    # The attacker replays the old token: rejected, and the session is revoked
    assert await _refresh_with(client, stolen) == 401
    # ...so the legitimate user's current token no longer works either
    assert await _refresh_with(client, legitimate) == 401


async def test_concurrent_refresh_is_tolerated_within_the_grace_period(
    client: AsyncClient,
) -> None:
    csrf = await _login(client)
    shared = client.cookies[REFRESH]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204

    # A second tab refreshes with the same token a moment later
    assert await _refresh_with(client, shared) == 204


async def test_logout_revokes_the_refresh_token_and_clears_cookies(
    client: AsyncClient,
) -> None:
    csrf = await _login(client)
    refresh_token = client.cookies[REFRESH]

    response = await client.post("/auth/logout", headers=csrf)
    assert response.status_code == 204
    assert ACCESS not in client.cookies
    assert REFRESH not in client.cookies

    assert await _refresh_with(client, refresh_token) == 401


async def test_logout_without_a_session_succeeds(client: AsyncClient) -> None:
    assert (await client.post("/auth/logout")).status_code == 204


async def test_refresh_without_cookie_is_rejected(client: AsyncClient) -> None:
    assert (await client.post("/auth/refresh")).status_code == 401


# ------------------------------------------------------------------------------
# Access tokens of a closed session stop working at once
# ------------------------------------------------------------------------------
async def _me_with(client: AsyncClient, access_token: str) -> tuple[int, object]:
    """Call /auth/me with only this access token, as a copy of it would be used."""
    client.cookies.clear()
    response = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {access_token}"}
    )
    return response.status_code, response.json().get("detail")


async def test_access_token_stops_working_after_logout(client: AsyncClient) -> None:
    csrf = await _login(client)
    access_token = client.cookies[ACCESS]
    refresh_token = client.cookies[REFRESH]
    assert (await _me_with(client, access_token))[0] == 200

    _restore_cookies(client, access_token, refresh_token)
    assert (await client.post("/auth/logout", headers=csrf)).status_code == 204

    assert await _me_with(client, access_token) == (401, "Session has ended")


async def test_access_token_survives_rotation(client: AsyncClient) -> None:
    """Refreshing keeps the session open: the previous access token, still
    unexpired, keeps working (e.g. a request already in flight)."""
    csrf = await _login(client)
    previous_access = client.cookies[ACCESS]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204

    assert (await _me_with(client, previous_access))[0] == 200


async def test_access_token_stops_working_after_token_reuse(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "REFRESH_TOKEN_REUSE_GRACE_SECONDS", 0)
    csrf = await _login(client)
    stolen = client.cookies[REFRESH]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204
    current_access = client.cookies[ACCESS]

    assert await _refresh_with(client, stolen) == 401

    assert await _me_with(client, current_access) == (401, "Session has ended")


async def test_other_sessions_of_the_user_are_not_affected(client: AsyncClient) -> None:
    credentials = {
        "email": f"session-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    first = await client.post("/auth/login", json=credentials)
    first_access = first.cookies[ACCESS]
    second = await client.post("/auth/login", json=credentials)
    second_csrf = {CSRF_HEADER_NAME: second.headers[CSRF_HEADER_NAME]}

    # Logging out the second session leaves the first one open
    assert (await client.post("/auth/logout", headers=second_csrf)).status_code == 204
    assert (await _me_with(client, first_access))[0] == 200


def _restore_cookies(client: AsyncClient, access_token: str, refresh_token: str) -> None:
    """Put back the session cookies cleared by _me_with."""
    client.cookies.set(ACCESS, access_token, path="/")
    client.cookies.set(REFRESH, refresh_token, path=settings.REFRESH_COOKIE_PATH)
