"""Two-factor authentication: setup, two-step login, recovery codes, disabling."""

import logging
import secrets
from collections.abc import Iterator
from dataclasses import dataclass

import pyotp
import pytest
from cryptography.fernet import Fernet
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME
from src.modules.auth import two_factor
from src.modules.auth.models import User

ACCESS = settings.ACCESS_COOKIE_NAME
REFRESH = settings.REFRESH_COOKIE_NAME
TICKET = settings.TWO_FACTOR_COOKIE_NAME


class FakeClock:
    """Controls the time seen by the TOTP checks, so tests never depend on
    crossing a 30-second boundary."""

    def __init__(self) -> None:
        self.now = 1_900_000_000.0

    def time(self) -> float:
        return self.now

    def advance(self, steps: int = 1) -> None:
        self.now += 30 * steps


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeClock]:
    fake = FakeClock()
    monkeypatch.setattr(two_factor, "time", fake)
    yield fake


@dataclass
class Account:
    email: str
    password: str
    csrf: dict[str, str]
    secret: str = ""
    recovery_codes: tuple[str, ...] = ()

    def code(self, clock: FakeClock) -> str:
        return pyotp.TOTP(self.secret).at(int(clock.now))


async def _register_and_login(client: AsyncClient) -> Account:
    email = f"twofa-{secrets.token_hex(6)}@example.com"
    password = secrets.token_urlsafe(16)
    credentials = {"email": email, "password": password}
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200, response.text
    assert response.json()["two_factor_enabled"] is False
    return Account(email, password, {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]})


async def _enable(client: AsyncClient, account: Account, clock: FakeClock) -> Account:
    response = await client.post(
        "/auth/2fa/setup", json={"password": account.password}, headers=account.csrf
    )
    assert response.status_code == 200, response.text
    account.secret = response.json()["secret"]
    response = await client.post(
        "/auth/2fa/enable", json={"code": account.code(clock)}, headers=account.csrf
    )
    assert response.status_code == 200, response.text
    account.recovery_codes = tuple(response.json()["recovery_codes"])
    clock.advance()
    return account


async def _logout(client: AsyncClient, account: Account) -> None:
    await client.post("/auth/logout", headers=account.csrf)
    client.cookies.clear()


async def _login_step_one(client: AsyncClient, account: Account) -> None:
    response = await client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    )
    assert response.status_code == 202, response.text
    assert response.json() == {"two_factor_required": True}


async def test_setup_returns_secret_and_qr_code(client: AsyncClient) -> None:
    account = await _register_and_login(client)
    response = await client.post(
        "/auth/2fa/setup", json={"password": account.password}, headers=account.csrf
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["secret"]) == 32
    assert body["otpauth_uri"].startswith("otpauth://totp/")
    assert body["secret"] in body["otpauth_uri"]
    assert body["qr_code_svg"].startswith("data:image/svg+xml")
    # Not active until a code confirms it
    me = await client.get("/auth/me")
    assert me.json()["two_factor_enabled"] is False


async def test_setup_requires_the_password(client: AsyncClient) -> None:
    account = await _register_and_login(client)
    response = await client.post(
        "/auth/2fa/setup", json={"password": "wrong-password"}, headers=account.csrf
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Incorrect password"


async def test_secret_is_stored_encrypted(
    client: AsyncClient, db_session: AsyncSession, clock: FakeClock
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    stored = (
        await db_session.execute(select(User.two_factor_secret).where(User.email == account.email))
    ).scalar_one()
    assert stored is not None
    assert account.secret not in stored
    assert settings.TOTP_ENCRYPTION_KEY is not None
    key = settings.TOTP_ENCRYPTION_KEY.get_secret_value().encode()
    assert Fernet(key).decrypt(stored.encode()).decode() == account.secret


async def test_enable_rejects_a_wrong_code(client: AsyncClient, clock: FakeClock) -> None:
    account = await _register_and_login(client)
    await client.post(
        "/auth/2fa/setup", json={"password": account.password}, headers=account.csrf
    )
    response = await client.post(
        "/auth/2fa/enable", json={"code": "000000"}, headers=account.csrf
    )
    assert response.status_code == 400
    assert (await client.get("/auth/me")).json()["two_factor_enabled"] is False


async def test_enable_needs_setup_first(client: AsyncClient) -> None:
    account = await _register_and_login(client)
    response = await client.post(
        "/auth/2fa/enable", json={"code": "123456"}, headers=account.csrf
    )
    assert response.status_code == 400


async def test_two_step_login(client: AsyncClient, clock: FakeClock) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    status = await client.get("/auth/2fa")
    assert status.json() == {"enabled": True, "recovery_codes_remaining": 10}
    await _logout(client, account)

    response = await client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    )
    assert response.status_code == 202
    # No session yet: only the short-lived ticket, scoped to the login path
    assert ACCESS not in response.cookies and REFRESH not in response.cookies
    ticket_cookie = next(
        c for c in response.headers.get_list("set-cookie") if c.startswith(f"{TICKET}=")
    )
    assert "HttpOnly" in ticket_cookie and "Secure" in ticket_cookie
    assert f"Path={settings.API_V1_PREFIX}/auth/login" in ticket_cookie
    assert (await client.get("/auth/me")).status_code == 401

    wrong = await client.post("/auth/login/2fa", json={"code": "000000"})
    assert wrong.status_code == 401

    response = await client.post("/auth/login/2fa", json={"code": account.code(clock)})
    assert response.status_code == 200, response.text
    assert response.json()["two_factor_enabled"] is True
    assert response.headers[CSRF_HEADER_NAME]
    assert ACCESS in response.cookies and REFRESH in response.cookies
    assert (await client.get("/auth/me")).status_code == 200


async def test_code_cannot_be_reused(client: AsyncClient, clock: FakeClock) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    await _logout(client, account)
    code = account.code(clock)

    await _login_step_one(client, account)
    assert (await client.post("/auth/login/2fa", json={"code": code})).status_code == 200
    await _logout(client, account)

    await _login_step_one(client, account)
    assert (await client.post("/auth/login/2fa", json={"code": code})).status_code == 401


async def test_code_from_the_next_step_is_accepted(
    client: AsyncClient, clock: FakeClock
) -> None:
    """One step of clock drift either way is tolerated."""
    account = await _enable(client, await _register_and_login(client), clock)
    await _logout(client, account)
    clock.advance()
    late_code = account.code(clock)
    clock.advance(-1)

    await _login_step_one(client, account)
    response = await client.post("/auth/login/2fa", json={"code": late_code})
    assert response.status_code == 200


async def test_recovery_code_works_once(client: AsyncClient, clock: FakeClock) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    assert len(account.recovery_codes) == 10
    assert len(set(account.recovery_codes)) == 10
    await _logout(client, account)
    code = account.recovery_codes[0]

    await _login_step_one(client, account)
    # Case and separators do not matter
    response = await client.post(
        "/auth/login/2fa", json={"code": code.upper().replace("-", " ")}
    )
    assert response.status_code == 200, response.text
    assert (await client.get("/auth/2fa")).json()["recovery_codes_remaining"] == 9
    await _logout(client, account)

    await _login_step_one(client, account)
    assert (await client.post("/auth/login/2fa", json={"code": code})).status_code == 401


async def test_second_step_needs_a_valid_ticket(
    client: AsyncClient, clock: FakeClock
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    access_token = client.cookies[ACCESS]
    await _logout(client, account)

    response = await client.post("/auth/login/2fa", json={"code": account.code(clock)})
    assert response.status_code == 401
    assert response.json()["detail"] == "Login expired, sign in again"

    # An access token is not a login ticket
    client.cookies.set(TICKET, access_token, path=f"{settings.API_V1_PREFIX}/auth/login")
    response = await client.post("/auth/login/2fa", json={"code": account.code(clock)})
    assert response.status_code == 401


async def test_wrong_codes_are_rate_limited(client: AsyncClient, clock: FakeClock) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    await _logout(client, account)
    await _login_step_one(client, account)

    for _ in range(settings.TWO_FACTOR_MAX_FAILURES):
        response = await client.post("/auth/login/2fa", json={"code": "000000"})
        assert response.status_code == 401
    response = await client.post("/auth/login/2fa", json={"code": account.code(clock)})
    assert response.status_code == 429
    assert "retry-after" in response.headers


async def test_blocked_login_codes_do_not_block_the_password_change(
    client: AsyncClient, clock: FakeClock
) -> None:
    """Whoever has only the password cannot stop the owner, already signed in,
    from changing it."""
    account = await _enable(client, await _register_and_login(client), clock)
    session = dict(client.cookies)
    client.cookies.clear()
    await _login_step_one(client, account)
    for _ in range(settings.TWO_FACTOR_MAX_FAILURES):
        await client.post("/auth/login/2fa", json={"code": "000000"})
    response = await client.post("/auth/login/2fa", json={"code": account.code(clock)})
    assert response.status_code == 429

    client.cookies.clear()
    response = await client.post(
        "/auth/password",
        json={
            "current_password": account.password,
            "new_password": secrets.token_urlsafe(16),
            "code": account.code(clock),
        },
        headers={**account.csrf, "Cookie": f"{ACCESS}={session[ACCESS]}"},
    )
    assert response.status_code == 204, response.text


async def test_enabling_logs_out_other_sessions(
    client: AsyncClient, clock: FakeClock
) -> None:
    account = await _register_and_login(client)
    other_refresh = client.cookies[REFRESH]
    other_access = client.cookies[ACCESS]
    other_csrf = account.csrf
    # A second login (e.g. another device) becomes the current session
    response = await client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    )
    account.csrf = {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]}
    current_refresh = client.cookies[REFRESH]
    current_access = client.cookies[ACCESS]

    await _enable(client, account, clock)

    # The other session's access token stops working at once, the current one does not
    other = await client.get("/auth/me", headers={"Authorization": f"Bearer {other_access}"})
    assert other.status_code == 401
    current = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {current_access}"}
    )
    assert current.status_code == 200

    client.cookies.clear()
    client.cookies.set(REFRESH, other_refresh, path=settings.REFRESH_COOKIE_PATH)
    assert (await client.post("/auth/refresh", headers=other_csrf)).status_code == 401
    client.cookies.clear()
    client.cookies.set(REFRESH, current_refresh, path=settings.REFRESH_COOKIE_PATH)
    assert (await client.post("/auth/refresh", headers=account.csrf)).status_code == 204


async def test_disable_requires_password_and_code(
    client: AsyncClient, clock: FakeClock
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)

    wrong_password = await client.post(
        "/auth/2fa/disable",
        json={"password": "wrong-password", "code": account.code(clock)},
        headers=account.csrf,
    )
    assert wrong_password.status_code == 400
    wrong_code = await client.post(
        "/auth/2fa/disable",
        json={"password": account.password, "code": "000000"},
        headers=account.csrf,
    )
    assert wrong_code.status_code == 400

    response = await client.post(
        "/auth/2fa/disable",
        json={"password": account.password, "code": account.code(clock)},
        headers=account.csrf,
    )
    assert response.status_code == 204
    assert (await client.get("/auth/2fa")).json() == {
        "enabled": False,
        "recovery_codes_remaining": 0,
    }

    await _logout(client, account)
    response = await client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    )
    assert response.status_code == 200


async def test_regenerated_recovery_codes_replace_the_old_ones(
    client: AsyncClient, clock: FakeClock
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    response = await client.post(
        "/auth/2fa/recovery-codes",
        json={"password": account.password, "code": account.code(clock)},
        headers=account.csrf,
    )
    assert response.status_code == 200
    new_codes = response.json()["recovery_codes"]
    assert set(new_codes).isdisjoint(account.recovery_codes)
    await _logout(client, account)

    await _login_step_one(client, account)
    old = await client.post("/auth/login/2fa", json={"code": account.recovery_codes[1]})
    assert old.status_code == 401
    new = await client.post("/auth/login/2fa", json={"code": new_codes[0]})
    assert new.status_code == 200


async def test_setup_unavailable_without_encryption_key(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    account = await _register_and_login(client)
    monkeypatch.setattr(settings, "TOTP_ENCRYPTION_KEY", None)
    response = await client.post(
        "/auth/2fa/setup", json={"password": account.password}, headers=account.csrf
    )
    assert response.status_code == 503


async def test_management_endpoints_need_the_csrf_token(client: AsyncClient) -> None:
    account = await _register_and_login(client)
    response = await client.post("/auth/2fa/setup", json={"password": account.password})
    assert response.status_code == 403


async def test_two_factor_events_are_logged(
    client: AsyncClient, clock: FakeClock, security_events
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    await _logout(client, account)
    await _login_step_one(client, account)
    assert (await client.post("/auth/login/2fa", json={"code": "000000"})).status_code == 401
    code = account.recovery_codes[0]
    assert (await client.post("/auth/login/2fa", json={"code": code})).status_code == 200

    names = [event["event"] for event in security_events.all()]
    for expected in (
        "two_factor_enabled",
        "login_second_factor_required",
        "two_factor_failed",
        "two_factor_verified",
    ):
        assert expected in names
    (verified,) = security_events.named("two_factor_verified")
    assert verified["factor"] == "recovery_code"
    (record,) = [r for r in security_events.records if "two_factor_verified" in r.getMessage()]
    assert record.levelno == logging.WARNING
    assert security_events.named("login_succeeded")[-1]["second_factor"] is True
    for line in security_events.lines:
        assert code not in line
        assert account.secret not in line
        assert account.password not in line


async def test_change_password_needs_a_code(client: AsyncClient, clock: FakeClock) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    new_password = secrets.token_urlsafe(16)
    body = {"current_password": account.password, "new_password": new_password}

    response = await client.post("/auth/password", json=body, headers=account.csrf)
    assert response.status_code == 400
    assert response.json()["detail"] == "Authentication code required"
    response = await client.post(
        "/auth/password", json={**body, "code": "000000"}, headers=account.csrf
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid authentication code"

    response = await client.post(
        "/auth/password", json={**body, "code": account.code(clock)}, headers=account.csrf
    )
    assert response.status_code == 204, response.text
    await _logout(client, account)
    account.password = new_password
    await _login_step_one(client, account)


@pytest.mark.parametrize("use_recovery_code", [False, True])
async def test_deleting_the_account_needs_a_code(
    client: AsyncClient, clock: FakeClock, use_recovery_code: bool
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    body = {"password": account.password}
    for attempt in (body, {**body, "code": "000000"}):
        response = await client.post("/auth/delete-account", json=attempt, headers=account.csrf)
        assert response.status_code == 400
    assert (await client.get("/auth/me")).status_code == 200

    code = account.recovery_codes[0] if use_recovery_code else account.code(clock)
    response = await client.post(
        "/auth/delete-account", json={**body, "code": code}, headers=account.csrf
    )
    assert response.status_code == 204, response.text


@pytest.mark.parametrize("code", ["١٢٣٤٥٦", "１２３４５６", "²²²²²²"])
async def test_codes_with_non_ascii_digits_are_just_wrong(
    client: AsyncClient, clock: FakeClock, code: str, security_events
) -> None:
    account = await _enable(client, await _register_and_login(client), clock)
    await _logout(client, account)
    await _login_step_one(client, account)

    response = await client.post("/auth/login/2fa", json={"code": code})
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid authentication code"
    assert len(security_events.named("two_factor_failed")) == 1
