"""HttpOnly session cookies: the browser stores the tokens, JavaScript cannot read them."""

from fastapi import Response

from src.core.config import settings


def _set(response: Response, name: str, value: str, max_age: int, path: str) -> None:
    """Set an HttpOnly cookie with the secure, SameSite and domain settings."""
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path=path,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
    )


def _delete(response: Response, name: str, path: str) -> None:
    """Delete a cookie; attributes must match the ones it was set with."""
    response.delete_cookie(
        name,
        path=path,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
    )


def set_session_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    """Store the access and refresh tokens in the session cookies.

    The access cookie is sent to every path; the refresh cookie only to the
    auth endpoints (REFRESH_COOKIE_PATH). Each expires with its token.
    """
    _set(
        response,
        settings.ACCESS_COOKIE_NAME,
        access_token,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    _set(
        response,
        settings.REFRESH_COOKIE_NAME,
        refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
        path=settings.REFRESH_COOKIE_PATH,
    )


def _two_factor_cookie_path() -> str:
    """Path of the 2FA ticket cookie: the login endpoints only."""
    # Sent only to /auth/login/2fa (and /auth/login, which ignores it)
    return f"{settings.API_V1_PREFIX}/auth/login"


def set_two_factor_cookie(response: Response, ticket: str) -> None:
    """Short-lived proof that the password was right, until the code is entered."""
    _set(
        response,
        settings.TWO_FACTOR_COOKIE_NAME,
        ticket,
        max_age=settings.TWO_FACTOR_LOGIN_TICKET_MINUTES * 60,
        path=_two_factor_cookie_path(),
    )


def clear_two_factor_cookie(response: Response) -> None:
    """Delete the 2FA ticket cookie once the login step is over."""
    _delete(response, settings.TWO_FACTOR_COOKIE_NAME, path=_two_factor_cookie_path())


def clear_session_cookies(response: Response) -> None:
    """Delete both session cookies (logout or failed refresh)."""
    _delete(response, settings.ACCESS_COOKIE_NAME, path="/")
    _delete(response, settings.REFRESH_COOKIE_NAME, path=settings.REFRESH_COOKIE_PATH)
