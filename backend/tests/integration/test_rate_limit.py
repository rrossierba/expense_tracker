"""Rate limits of login and registration."""

import secrets

from httpx import AsyncClient

from src.core.config import settings


async def _register(client: AsyncClient) -> dict[str, str]:
    credentials = {
        "email": f"limit-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    return credentials


async def test_repeated_failures_lock_the_email_even_with_the_right_password(
    client: AsyncClient,
) -> None:
    credentials = await _register(client)
    wrong = {"email": credentials["email"], "password": "wrong-password"}

    for _ in range(settings.LOGIN_MAX_FAILURES_PER_EMAIL):
        assert (await client.post("/auth/login", json=wrong)).status_code == 401

    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 429
    assert int(response.headers["Retry-After"]) > 0


async def test_successful_login_resets_the_failure_counter(
    client: AsyncClient,
) -> None:
    credentials = await _register(client)
    wrong = {"email": credentials["email"], "password": "wrong-password"}

    for _ in range(settings.LOGIN_MAX_FAILURES_PER_EMAIL - 1):
        await client.post("/auth/login", json=wrong)
    assert (await client.post("/auth/login", json=credentials)).status_code == 200
    assert (await client.post("/auth/login", json=wrong)).status_code == 401


async def test_login_attempts_are_limited_per_ip(client: AsyncClient) -> None:
    for _ in range(settings.LOGIN_MAX_ATTEMPTS_PER_IP):
        payload = {
            "email": f"spray-{secrets.token_hex(6)}@example.com",
            "password": "password123",
        }
        assert (await client.post("/auth/login", json=payload)).status_code == 401

    payload = {"email": "another@example.com", "password": "password123"}
    assert (await client.post("/auth/login", json=payload)).status_code == 429


async def test_registrations_are_limited_per_ip(client: AsyncClient) -> None:
    for _ in range(settings.REGISTER_MAX_ATTEMPTS_PER_IP):
        await _register(client)

    payload = {"email": "one-more@example.com", "password": "password123"}
    assert (await client.post("/auth/register", json=payload)).status_code == 429
