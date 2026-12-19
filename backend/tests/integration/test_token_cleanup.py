"""Daily cleanup of expired refresh tokens."""

import secrets
import uuid
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.csrf import CSRF_HEADER_NAME
from src.modules.auth.models import RefreshToken, User
from src.modules.auth.service import (
    EXPIRED_REFRESH_TOKEN_RETENTION,
    purge_expired_refresh_tokens,
)


async def _register(client: AsyncClient) -> tuple[dict[str, str], dict[str, str]]:
    credentials = {
        "email": f"cleanup-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200
    return credentials, {CSRF_HEADER_NAME: response.headers[CSRF_HEADER_NAME]}


async def test_only_tokens_expired_beyond_the_retention_are_deleted(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    credentials, _ = await _register(client)
    user = (
        await db_session.execute(select(User).where(User.email == credentials["email"]))
    ).scalar_one()
    now = datetime.now(UTC)
    family = uuid.uuid4()

    def token(expires_at: datetime, revoked: bool = False) -> RefreshToken:
        return RefreshToken(
            id=uuid.uuid4(),
            user_id=user.id,
            family_id=family,
            expires_at=expires_at,
            revoked_at=now if revoked else None,
            revoked_reason="rotated" if revoked else None,
        )

    old = token(now - EXPIRED_REFRESH_TOKEN_RETENTION - timedelta(hours=1))
    old_revoked = token(now - timedelta(days=30), revoked=True)
    recently_expired = token(now - timedelta(hours=1))
    # Revoked but not expired: still needed to detect the reuse of a rotated token
    rotated = token(now + timedelta(days=3), revoked=True)
    db_session.add_all([old, old_revoked, recently_expired, rotated])
    await db_session.commit()

    deleted = await purge_expired_refresh_tokens(db_session, now=now)

    assert deleted == 2
    remaining = set(
        (
            await db_session.execute(
                select(RefreshToken.id).where(RefreshToken.user_id == user.id)
            )
        ).scalars()
    )
    assert old.id not in remaining
    assert old_revoked.id not in remaining
    assert {recently_expired.id, rotated.id} <= remaining
    # The login session of _register is untouched
    assert len(remaining) == 3


async def test_active_sessions_keep_working_after_cleanup(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    _, csrf = await _register(client)

    await purge_expired_refresh_tokens(db_session)

    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204
    assert (await client.get("/auth/me")).status_code == 200


async def test_rotated_tokens_are_kept_until_they_expire(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Reuse detection needs the rotated token's row while the token is valid
    (test_sessions.py covers the detection itself)."""
    from src.core.config import settings

    _, csrf = await _register(client)
    first = client.cookies[settings.REFRESH_COOKIE_NAME]
    assert (await client.post("/auth/refresh", headers=csrf)).status_code == 204

    later = datetime.now(UTC) + timedelta(minutes=5)
    await purge_expired_refresh_tokens(db_session, now=later)

    stored = await db_session.get(RefreshToken, uuid.UUID(_jti(first)))
    assert stored is not None
    assert stored.revoked_reason == "rotated"


def _jti(token: str) -> str:
    from src.core.security import decode_token

    return str(decode_token(token)["jti"])
