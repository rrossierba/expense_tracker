"""HttpOnly session cookies: the browser stores the tokens, JavaScript cannot read them."""

from fastapi import Response

from src.core.config import settings


def _set(response: Response, name: str, value: str, max_age: int, path: str) -> None:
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
    response.delete_cookie(
        name,
        path=path,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
    )


def set_session_cookies(response: Response, access_token: str, refresh_token: str) -> None:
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


def clear_session_cookies(response: Response) -> None:
    _delete(response, settings.ACCESS_COOKIE_NAME, path="/")
    _delete(response, settings.REFRESH_COOKIE_NAME, path=settings.REFRESH_COOKIE_PATH)
