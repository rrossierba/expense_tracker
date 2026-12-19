"""CSRF protection of cookie-authenticated writes (src/core/csrf.py)."""

import secrets

from httpx import AsyncClient

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME

ALLOWED_ORIGIN = settings.BACKEND_CORS_ORIGINS[0]


async def _login(client: AsyncClient) -> str:
    credentials = {
        "email": f"csrf-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200
    return response.headers[CSRF_HEADER_NAME]


async def test_write_with_valid_origin_and_token_succeeds(client: AsyncClient) -> None:
    token = await _login(client)
    response = await client.post(
        "/accounts", json={"name": "X"}, headers={CSRF_HEADER_NAME: token}
    )
    assert response.status_code == 201


async def test_write_without_token_is_rejected(client: AsyncClient) -> None:
    await _login(client)
    response = await client.post("/accounts", json={"name": "X"})
    assert response.status_code == 403
    assert response.json()["detail"] == "Missing CSRF token"


async def test_write_with_wrong_token_is_rejected(client: AsyncClient) -> None:
    await _login(client)
    response = await client.post(
        "/accounts", json={"name": "X"}, headers={CSRF_HEADER_NAME: "0" * 64}
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Invalid CSRF token"


async def test_token_of_another_session_is_rejected(client: AsyncClient) -> None:
    other_session_token = await _login(client)
    client.cookies.clear()
    await _login(client)

    response = await client.post(
        "/accounts",
        json={"name": "X"},
        headers={CSRF_HEADER_NAME: other_session_token},
    )
    assert response.status_code == 403


async def test_write_from_foreign_origin_is_rejected_even_with_token(
    client: AsyncClient,
) -> None:
    token = await _login(client)
    response = await client.post(
        "/accounts",
        json={"name": "X"},
        headers={"Origin": "https://evil.example", CSRF_HEADER_NAME: token},
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Origin not allowed"


async def test_write_without_origin_is_rejected(client: AsyncClient) -> None:
    token = await _login(client)
    del client.headers["Origin"]
    response = await client.post(
        "/accounts", json={"name": "X"}, headers={CSRF_HEADER_NAME: token}
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Missing Origin header"


async def test_reads_do_not_need_a_token(client: AsyncClient) -> None:
    await _login(client)
    assert (await client.get("/accounts")).status_code == 200


async def test_csrf_endpoint_returns_the_session_token(client: AsyncClient) -> None:
    token = await _login(client)
    response = await client.get("/auth/csrf")
    assert response.status_code == 200
    assert response.json()["csrf_token"] == token


async def test_csrf_endpoint_requires_a_session(client: AsyncClient) -> None:
    assert (await client.get("/auth/csrf")).status_code == 401


async def test_token_survives_refresh(client: AsyncClient) -> None:
    token = await _login(client)
    response = await client.post("/auth/refresh", headers={CSRF_HEADER_NAME: token})
    assert response.status_code == 204
    assert response.headers[CSRF_HEADER_NAME] == token


async def test_bearer_clients_without_cookies_are_not_affected(
    client: AsyncClient, auth_headers: dict[str, str]
) -> None:
    del client.headers["Origin"]
    response = await client.post("/accounts", json={"name": "X"}, headers=auth_headers)
    assert response.status_code == 201


async def test_tokens_without_session_claim_are_refused(client: AsyncClient) -> None:
    from src.core.security import create_access_token

    await _login(client)
    me = (await client.get("/auth/me")).json()
    legacy = create_access_token(me["id"])  # like tokens issued before `fam` existed
    client.cookies.clear()
    response = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {legacy}"}
    )
    assert response.status_code == 401
