"""Security events: what is logged, and that secrets never are."""

import json
import logging
import secrets

import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME
from src.core.security_log import email_hash, log_security_event

REFRESH = settings.REFRESH_COOKIE_NAME


def _credentials() -> dict[str, str]:
    return {
        "email": f"log-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }


def _assert_not_logged(events, *values: str) -> None:
    for line in events.lines:
        for value in values:
            assert value.lower() not in line.lower()


# ------------------------------------------------------------------------------
# The logging function itself
# ------------------------------------------------------------------------------
def test_fields_outside_the_allowlist_are_refused() -> None:
    with pytest.raises(ValueError, match="password"):
        log_security_event("login_failed", password="hunter2")  # type: ignore[arg-type]


def test_values_cannot_forge_log_lines(security_events) -> None:
    log_security_event("csrf_rejected", origin="https://evil.example\nINFO fake event")
    (line,) = security_events.lines
    assert "\n" not in line
    assert json.loads(line)["origin"] == "https://evil.example\nINFO fake event"


def test_long_values_are_truncated(security_events) -> None:
    log_security_event("csrf_rejected", origin="x" * 5000)
    assert len(security_events.all()[0]["origin"]) <= 201


def test_email_hash_is_stable_and_hides_the_address() -> None:
    email = "Someone@Example.com"
    assert email_hash(email) == email_hash(" someone@example.com ")
    assert email_hash(email) != email_hash("other@example.com")
    assert "someone" not in email_hash(email)


# ------------------------------------------------------------------------------
# Events from the API
# ------------------------------------------------------------------------------
async def test_failed_login_of_unknown_email(client: AsyncClient, security_events) -> None:
    credentials = _credentials()
    assert (await client.post("/auth/login", json=credentials)).status_code == 401

    (event,) = security_events.named("login_failed")
    assert event["reason"] == "unknown_email"
    assert event["email_hash"] == email_hash(credentials["email"])
    assert event["user_id"] is None
    assert event["ip"]
    _assert_not_logged(security_events, credentials["email"], credentials["password"])


async def test_failed_and_successful_login(client: AsyncClient, security_events) -> None:
    credentials = _credentials()
    registered = await client.post("/auth/register", json=credentials)
    user_id = registered.json()["id"]

    wrong = {**credentials, "password": secrets.token_urlsafe(16)}
    assert (await client.post("/auth/login", json=wrong)).status_code == 401
    assert (await client.post("/auth/login", json=credentials)).status_code == 200

    assert security_events.named("user_registered")[0]["user_id"] == user_id
    (failed,) = security_events.named("login_failed")
    assert (failed["user_id"], failed["reason"]) == (user_id, "wrong_password")
    (succeeded,) = security_events.named("login_succeeded")
    assert succeeded["user_id"] == user_id
    assert succeeded["second_factor"] is False
    _assert_not_logged(
        security_events, credentials["email"], credentials["password"], wrong["password"]
    )


async def test_rate_limited_email_is_pseudonymized(
    client: AsyncClient, security_events
) -> None:
    credentials = _credentials()
    for _ in range(settings.LOGIN_MAX_FAILURES_PER_EMAIL + 1):
        await client.post("/auth/login", json=credentials)

    (event,) = security_events.named("rate_limited")
    assert event["scope"] == "login:email"
    assert event["email_hash"] == email_hash(credentials["email"])
    assert event["retry_after"] > 0
    _assert_not_logged(security_events, credentials["email"])


async def test_reused_refresh_token_and_logout(
    client: AsyncClient, security_events, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "REFRESH_TOKEN_REUSE_GRACE_SECONDS", 0)
    credentials = _credentials()
    await client.post("/auth/register", json=credentials)
    login = await client.post("/auth/login", json=credentials)
    csrf = {CSRF_HEADER_NAME: login.headers[CSRF_HEADER_NAME]}
    stolen = client.cookies[REFRESH]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204

    client.cookies.set(REFRESH, stolen, path=settings.REFRESH_COOKIE_PATH)
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 401

    (event,) = security_events.named("refresh_token_reused")
    assert event["reason"] == "rotated"
    assert event["family_id"] == security_events.named("login_succeeded")[0]["family_id"]
    records = [r for r in security_events.records if "refresh_token_reused" in r.getMessage()]
    assert records[0].levelno == logging.WARNING
    _assert_not_logged(security_events, stolen)


async def test_logout_is_logged(client: AsyncClient, security_events) -> None:
    credentials = _credentials()
    await client.post("/auth/register", json=credentials)
    login = await client.post("/auth/login", json=credentials)
    csrf = {CSRF_HEADER_NAME: login.headers[CSRF_HEADER_NAME]}
    assert (await client.post("/auth/logout", headers=csrf)).status_code == 204

    (event,) = security_events.named("logout")
    assert event["user_id"] == login.json()["id"]


async def test_csrf_rejection_is_logged(client: AsyncClient, security_events) -> None:
    credentials = _credentials()
    await client.post("/auth/register", json=credentials)
    await client.post("/auth/login", json=credentials)

    response = await client.post(
        "/accounts", json={}, headers={"Origin": "https://evil.example"}
    )
    assert response.status_code == 403

    (event,) = security_events.named("csrf_rejected")
    assert event["reason"] == "Origin not allowed"
    assert event["origin"] == "https://evil.example"
    assert (event["method"], event["path"]) == ("POST", "/api/v1/accounts")
