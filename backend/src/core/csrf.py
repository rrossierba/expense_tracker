"""CSRF protection for requests authenticated by the session cookies.

Two independent checks apply to every state-changing request that carries a
session cookie:

1. The Origin header must be present and in BACKEND_CORS_ORIGINS.
2. The X-CSRF-Token header must carry the token of the current session.

The token is an HMAC of the session's family id (the `fam` claim shared by the
access and refresh tokens of one login), keyed with a key derived from
SECRET_KEY. It needs no storage, changes at every login, and cannot be
computed or read by another site: the API hands it out only in response
headers and bodies, which CORS keeps from foreign origins.

Requests without session cookies (e.g. API clients using the Authorization
header) are not exposed to CSRF and are not checked.
"""

import hashlib
import hmac
from collections.abc import Mapping

import jwt

from src.core.config import settings

CSRF_HEADER_NAME = "X-CSRF-Token"
UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

# Starting a session does not need a token (there is no session yet); the
# Origin check still applies.
TOKEN_EXEMPT_PATHS = frozenset(
    {
        f"{settings.API_V1_PREFIX}/auth/login",
        f"{settings.API_V1_PREFIX}/auth/login/2fa",
        f"{settings.API_V1_PREFIX}/auth/register",
    }
)


def _csrf_key() -> bytes:
    """HMAC key of the CSRF tokens."""
    # Separate key from the JWT signing key, derived from the same secret
    return hmac.new(
        settings.SECRET_KEY.encode(), b"expense-tracker-csrf-v1", hashlib.sha256
    ).digest()


def csrf_token_for_family(family_id: str) -> str:
    """CSRF token of the login session `family_id` (hex HMAC-SHA256).

    The same session always gets the same token, so it needs no storage.
    """
    return hmac.new(_csrf_key(), family_id.encode(), hashlib.sha256).hexdigest()


def session_family_from_cookies(cookies: Mapping[str, str]) -> str | None:
    """`fam` claim of the session cookies, or None if there is no valid one.

    The signature is verified; expiry is not, so the check also works while
    the access cookie is expired and about to be refreshed.
    """
    for name in (settings.ACCESS_COOKIE_NAME, settings.REFRESH_COOKIE_NAME):
        token = cookies.get(name)
        if not token:
            continue
        try:
            payload = jwt.decode(
                token,
                settings.SECRET_KEY,
                algorithms=[settings.ALGORITHM],
                options={"verify_exp": False},
            )
        except jwt.PyJWTError:
            continue
        family_id = payload.get("fam")
        if isinstance(family_id, str) and family_id:
            return family_id
    return None


def csrf_failure(
    method: str, path: str, headers: Mapping[str, str], cookies: Mapping[str, str]
) -> str | None:
    """Return the reason to reject the request, or None if it may proceed."""
    if method not in UNSAFE_METHODS:
        return None
    if (
        settings.ACCESS_COOKIE_NAME not in cookies
        and settings.REFRESH_COOKIE_NAME not in cookies
    ):
        return None

    origin = headers.get("origin")
    if origin is None:
        return "Missing Origin header"
    if origin not in settings.BACKEND_CORS_ORIGINS:
        return "Origin not allowed"

    if path in TOKEN_EXEMPT_PATHS:
        return None

    family_id = session_family_from_cookies(cookies)
    sent_token = headers.get(CSRF_HEADER_NAME.lower())
    if family_id is None or not sent_token:
        return "Missing CSRF token"
    if not hmac.compare_digest(sent_token, csrf_token_for_family(family_id)):
        return "Invalid CSRF token"
    return None
