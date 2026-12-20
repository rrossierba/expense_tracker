"""Password hashing (Argon2id) and creation and validation of the JWTs."""

from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash

from src.core.config import settings

# Argon2id password hasher with modern secure defaults
password_hash = PasswordHash.recommended()


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify plain password against hashed password."""
    return password_hash.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    """Generate secure Argon2id hash from plain password."""
    return password_hash.hash(password)


def create_jwt_token(
    subject: str,
    expires_delta: timedelta,
    token_type: str,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    """Create a signed JWT token with expiration and subject claims."""
    now = datetime.now(UTC)
    expire = now + expires_delta
    payload: dict[str, Any] = {
        **(extra_claims or {}),
        "sub": subject,
        "type": token_type,
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def create_access_token(
    subject: str,
    expires_delta: timedelta | None = None,
    family_id: str | None = None,
) -> str:
    """Create an access token with short-lived expiration.

    `fam` is the login session the token belongs to (also used for CSRF).
    """
    delta = expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    claims = {"fam": family_id} if family_id else None
    return create_jwt_token(subject=subject, expires_delta=delta, token_type="access", extra_claims=claims)  # token type, not a password # noqa: S106 # nosec B106


def create_refresh_token(
    subject: str,
    expires_delta: timedelta | None = None,
    jti: str | None = None,
    family_id: str | None = None,
) -> str:
    """Create a refresh token with long-lived expiration.

    `jti` identifies the token in the refresh_tokens table and `fam` the login
    session it belongs to, so it can be rotated and revoked.
    """
    delta = expires_delta or timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    claims = {key: value for key, value in {"jti": jti, "fam": family_id}.items() if value}
    return create_jwt_token(subject=subject, expires_delta=delta, token_type="refresh", extra_claims=claims)  # token type, not a password # noqa: S106 # nosec B106


TWO_FACTOR_TICKET_TYPE = "two_factor"  # token type, not a password # noqa: S105 # nosec B105


def create_two_factor_ticket(subject: str) -> str:
    """Proves that the password was checked; useless without the second factor."""
    return create_jwt_token(
        subject=subject,
        expires_delta=timedelta(minutes=settings.TWO_FACTOR_LOGIN_TICKET_MINUTES),
        token_type=TWO_FACTOR_TICKET_TYPE,
    )


def decode_token(token: str) -> dict[str, Any]:
    """Decode and validate signature and expiration of a JWT token."""
    return jwt.decode(
        token,
        settings.SECRET_KEY,
        algorithms=[settings.ALGORITHM],
    )

