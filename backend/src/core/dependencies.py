"""FastAPI dependencies shared by the routers: database session and the
authenticated user of the request.
"""

import uuid
from typing import Annotated

import jwt
from fastapi import Cookie, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.database import get_db
from src.core.exceptions import ForbiddenException, UnauthorizedException
from src.core.security import decode_token
from src.modules.auth.models import User
from src.modules.auth.service import auth_service

# The browser authenticates with the HttpOnly access cookie. An explicit
# "Authorization: Bearer" header is also accepted (API clients, tests) and takes
# precedence over the cookie.
bearer_scheme = HTTPBearer(auto_error=False)

DBSession = Annotated[AsyncSession, Depends(get_db)]
BearerDep = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]
AccessCookie = Annotated[
    str | None, Cookie(alias=settings.ACCESS_COOKIE_NAME, include_in_schema=False)
]


async def get_current_user(
    request: Request,
    db: DBSession,
    bearer: BearerDep = None,
    access_cookie: AccessCookie = None,
) -> User:
    """Return the user authenticated by the access token of the request.

    The token comes from the Authorization header if present, otherwise
    from the access cookie. It must be an access token that belongs to a
    login session still open. The session family id is stored in
    `request.state.session_family`.

    Raises:
        UnauthorizedException: if the token is missing, invalid, expired,
            of the wrong type, or its user or session no longer exists.
        ForbiddenException: if the user account is inactive.
    """
    token = bearer.credentials if bearer else access_cookie
    if not token:
        raise UnauthorizedException("Not authenticated")

    try:
        payload = decode_token(token)
    except jwt.PyJWTError:
        raise UnauthorizedException("Could not validate credentials") from None

    if payload.get("type") != "access":
        raise UnauthorizedException("Invalid token type")

    # Every session token carries its login session; older tokens without it
    # are refused, so the client refreshes and gets one (needed for CSRF).
    if not payload.get("fam"):
        raise UnauthorizedException("Token missing session")

    user_id_raw = payload.get("sub")
    if not user_id_raw:
        raise UnauthorizedException("Token missing subject")

    try:
        user_id = uuid.UUID(user_id_raw)
        family_id = uuid.UUID(payload["fam"])
    except (TypeError, ValueError):
        raise UnauthorizedException("Invalid user ID in token") from None

    user, session_open = await auth_service.get_with_session_state(db, user_id, family_id)
    if not user:
        raise UnauthorizedException("User not found")
    if not session_open:
        # Logged out, revoked after token reuse, or closed by a 2FA change
        raise UnauthorizedException("Session has ended")

    if not user.is_active:
        raise ForbiddenException("Account is inactive")

    # Login session of this request, e.g. to keep it when others are revoked
    request.state.session_family = payload["fam"]
    return user


def get_session_family(
    request: Request, _user: Annotated[User, Depends(get_current_user)]
) -> str | None:
    """Family id (`fam` claim) of the current login session."""
    family = getattr(request.state, "session_family", None)
    return family if isinstance(family, str) else None


CurrentUser = Annotated[User, Depends(get_current_user)]
SessionFamily = Annotated[str | None, Depends(get_session_family)]

__all__ = [
    "get_db",
    "DBSession",
    "get_current_user",
    "CurrentUser",
    "SessionFamily",
]
