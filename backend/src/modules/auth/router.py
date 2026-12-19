from typing import Annotated

from fastapi import APIRouter, Cookie, Request, Response, status
from fastapi.responses import JSONResponse

from src.core.config import settings
from src.core.cookies import clear_session_cookies, set_session_cookies
from src.core.csrf import (
    CSRF_HEADER_NAME,
    csrf_token_for_family,
    session_family_from_cookies,
)
from src.core.dependencies import CurrentUser, DBSession
from src.core.exceptions import UnauthorizedException
from src.core.rate_limit import client_ip, rate_limiter
from src.modules.auth.schemas import (
    CsrfTokenResponse,
    UserCreate,
    UserLogin,
    UserResponse,
    UserUpdate,
)
from src.modules.auth.service import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])

RefreshCookie = Annotated[
    str | None, Cookie(alias=settings.REFRESH_COOKIE_NAME, include_in_schema=False)
]


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user",
)
async def register(
    user_in: UserCreate,
    request: Request,
    db: DBSession,
) -> UserResponse:
    """Register a new user with email, password and base financial preferences."""
    ip_key = f"register:ip:{client_ip(request)}"
    window = settings.REGISTER_RATE_LIMIT_WINDOW_SECONDS
    rate_limiter.check(ip_key, settings.REGISTER_MAX_ATTEMPTS_PER_IP, window)
    rate_limiter.hit(ip_key, window)

    user = await auth_service.register_user(db=db, user_in=user_in)
    return UserResponse.model_validate(user)


@router.post(
    "/login",
    response_model=UserResponse,
    summary="Authenticate and start a session",
    responses={429: {"description": "Too many login attempts"}},
)
async def login(
    credentials: UserLogin,
    request: Request,
    response: Response,
    db: DBSession,
) -> UserResponse:
    """Check email and password and set the session cookies.

    The tokens are only sent as HttpOnly cookies, never in the response body,
    so scripts running in the page cannot read them.
    """
    window = settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS
    ip_key = f"login:ip:{client_ip(request)}"
    email_key = f"login:email:{credentials.email.lower()}"
    rate_limiter.check(ip_key, settings.LOGIN_MAX_ATTEMPTS_PER_IP, window)
    rate_limiter.check(email_key, settings.LOGIN_MAX_FAILURES_PER_EMAIL, window)
    rate_limiter.hit(ip_key, window)

    try:
        user = await auth_service.authenticate_user(
            db=db,
            email=credentials.email,
            password=credentials.password,
        )
    except UnauthorizedException:
        rate_limiter.hit(email_key, window)
        raise
    rate_limiter.reset(email_key)

    tokens = await auth_service.start_session(db, user)
    set_session_cookies(response, tokens.access_token, tokens.refresh_token)
    response.headers[CSRF_HEADER_NAME] = csrf_token_for_family(tokens.family_id)
    return UserResponse.model_validate(user)


@router.post(
    "/refresh",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Rotate the session cookies",
    responses={401: {"description": "Missing, expired or revoked refresh token"}},
)
async def refresh_session(
    db: DBSession,
    refresh_token: RefreshCookie = None,
) -> Response:
    """Exchange the refresh cookie for a new pair of session cookies."""
    try:
        if not refresh_token:
            raise UnauthorizedException("Missing refresh token")
        tokens = await auth_service.rotate_refresh_token(db, refresh_token)
    except UnauthorizedException as exc:
        error = JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
            headers=exc.headers,
        )
        clear_session_cookies(error)
        return error

    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    set_session_cookies(response, tokens.access_token, tokens.refresh_token)
    response.headers[CSRF_HEADER_NAME] = csrf_token_for_family(tokens.family_id)
    return response


@router.get(
    "/csrf",
    response_model=CsrfTokenResponse,
    summary="Get the CSRF token of the current session",
    responses={401: {"description": "No valid session cookie"}},
)
async def get_csrf_token(request: Request, response: Response) -> CsrfTokenResponse:
    """Token to send in the X-CSRF-Token header of state-changing requests.

    Login and refresh already return it in the X-CSRF-Token response header;
    this endpoint lets the client recover it, e.g. after a page reload.
    """
    family_id = session_family_from_cookies(request.cookies)
    if family_id is None:
        raise UnauthorizedException("No active session")
    token = csrf_token_for_family(family_id)
    response.headers[CSRF_HEADER_NAME] = token
    return CsrfTokenResponse(csrf_token=token)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="End the session",
)
async def logout(
    db: DBSession,
    refresh_token: RefreshCookie = None,
) -> Response:
    """Revoke the session's refresh tokens and clear the cookies.

    Works without a valid access token, so an expired session can still log out.
    """
    await auth_service.end_session(db, refresh_token)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookies(response)
    return response


@router.get(
    "/me",
    response_model=UserResponse,
    summary="Get current authenticated user profile",
)
async def get_current_user_profile(
    current_user: CurrentUser,
) -> UserResponse:
    """Retrieve profile data for currently authenticated user."""
    return UserResponse.model_validate(current_user)


@router.patch(
    "/me",
    response_model=UserResponse,
    summary="Update the current user's preferences (base currency, time zone)",
)
async def update_current_user_profile(
    user_in: UserUpdate,
    current_user: CurrentUser,
    db: DBSession,
) -> UserResponse:
    user = await auth_service.update_profile(db, current_user, user_in)
    return UserResponse.model_validate(user)
