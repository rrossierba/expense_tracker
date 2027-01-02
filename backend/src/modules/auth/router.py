"""API routes of authentication and of the user's profile (`/auth`).

Sessions live in HttpOnly cookies (see src/core/cookies.py); writes
authenticated by cookie also need the CSRF token (see src/core/csrf.py).
"""

import uuid
from typing import Annotated

import jwt
from fastapi import APIRouter, Cookie, Request, Response, status
from fastapi.responses import JSONResponse

from src.core.config import settings
from src.core.cookies import (
    clear_session_cookies,
    clear_two_factor_cookie,
    set_session_cookies,
    set_two_factor_cookie,
)
from src.core.csrf import (
    CSRF_HEADER_NAME,
    csrf_token_for_family,
    session_family_from_cookies,
)
from src.core.dependencies import CurrentUser, DBSession, SessionFamily
from src.core.exceptions import ForbiddenException, UnauthorizedException
from src.core.rate_limit import client_ip, failure_blocker, rate_limiter
from src.core.security import (
    TWO_FACTOR_TICKET_TYPE,
    create_two_factor_ticket,
    decode_token,
)
from src.core.security_log import log_security_event
from src.modules.auth.schemas import (
    AccountDeletion,
    CsrfTokenResponse,
    PasswordAndCode,
    PasswordChange,
    PasswordConfirmation,
    RecoveryCodesResponse,
    TwoFactorChallengeResponse,
    TwoFactorCode,
    TwoFactorSetupResponse,
    TwoFactorStatusResponse,
    UserCreate,
    UserLogin,
    UserResponse,
    UserUpdate,
)
from src.modules.auth.service import auth_service
from src.modules.auth.two_factor import two_factor_service

router = APIRouter(prefix="/auth", tags=["Authentication"])

RefreshCookie = Annotated[
    str | None, Cookie(alias=settings.REFRESH_COOKIE_NAME, include_in_schema=False)
]
TwoFactorCookie = Annotated[
    str | None, Cookie(alias=settings.TWO_FACTOR_COOKIE_NAME, include_in_schema=False)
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
    responses={
        202: {
            "model": TwoFactorChallengeResponse,
            "description": "Password accepted; send the 2FA code to /auth/login/2fa",
        },
        429: {"description": "Too many login attempts"},
    },
)
async def login(
    credentials: UserLogin,
    request: Request,
    response: Response,
    db: DBSession,
) -> UserResponse | JSONResponse:
    """Check email and password and set the session cookies.

    The tokens are only sent as HttpOnly cookies, never in the response body,
    so scripts running in the page cannot read them.

    With two-factor authentication enabled no session starts yet: the response
    is 202 with a short-lived HttpOnly ticket cookie, and the session starts
    once POST /auth/login/2fa receives a valid code.
    """
    window = settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS
    ip_key = f"login:ip:{client_ip(request)}"
    email_key = f"login:email:{credentials.email.lower()}"
    rate_limiter.check(ip_key, settings.LOGIN_MAX_ATTEMPTS_PER_IP, window)
    failure_blocker.attempt(
        email_key,
        limit=settings.LOGIN_MAX_FAILURES_PER_EMAIL,
        first_block=window,
        max_block=settings.LOGIN_MAX_BLOCK_SECONDS,
    )
    rate_limiter.hit(ip_key, window)

    try:
        user = await auth_service.authenticate_user(
            db=db,
            email=credentials.email,
            password=credentials.password,
        )
    except ForbiddenException:  # right password, inactive account
        failure_blocker.reset(email_key)
        raise
    failure_blocker.reset(email_key)

    if user.two_factor_enabled:
        challenge = JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=TwoFactorChallengeResponse().model_dump(),
        )
        set_two_factor_cookie(challenge, create_two_factor_ticket(str(user.id)))
        log_security_event("login_second_factor_required", user_id=user.id)
        return challenge

    tokens = await auth_service.start_session(db, user)
    log_security_event(
        "login_succeeded", user_id=user.id, second_factor=False, family_id=tokens.family_id
    )
    set_session_cookies(response, tokens.access_token, tokens.refresh_token)
    response.headers[CSRF_HEADER_NAME] = csrf_token_for_family(tokens.family_id)
    return UserResponse.model_validate(user)


@router.post(
    "/login/2fa",
    response_model=UserResponse,
    summary="Complete a login with the two-factor code",
    responses={
        401: {"description": "Wrong code, or the login ticket is missing or expired"},
        429: {"description": "Too many wrong codes"},
    },
)
async def login_two_factor(
    body: TwoFactorCode,
    request: Request,
    response: Response,
    db: DBSession,
    ticket: TwoFactorCookie = None,
) -> UserResponse:
    """Check the authenticator or recovery code and start the session."""
    ip_key = f"login:ip:{client_ip(request)}"
    window = settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS
    rate_limiter.check(ip_key, settings.LOGIN_MAX_ATTEMPTS_PER_IP, window)
    rate_limiter.hit(ip_key, window)

    expired = UnauthorizedException("Login expired, sign in again")
    if not ticket:
        raise expired
    try:
        payload = decode_token(ticket)
        user_id = uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        raise expired from None
    if payload.get("type") != TWO_FACTOR_TICKET_TYPE:
        raise expired

    user = await auth_service.get_by_id(db, user_id)
    if user is None or not user.is_active or not user.two_factor_enabled:
        raise expired

    if not await two_factor_service.verify_login_code(db, user, body.code):
        raise UnauthorizedException("Invalid authentication code")

    tokens = await auth_service.start_session(db, user)  # also saves the used code
    log_security_event(
        "login_succeeded", user_id=user.id, second_factor=True, family_id=tokens.family_id
    )
    await db.refresh(user)  # updated_at was set by the database
    set_session_cookies(response, tokens.access_token, tokens.refresh_token)
    clear_two_factor_cookie(response)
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
    summary="Update the current user's preferences (base currency, time zone, language)",
)
async def update_current_user_profile(
    user_in: UserUpdate,
    current_user: CurrentUser,
    db: DBSession,
) -> UserResponse:
    """Change the base currency, time zone and/or language of the current user."""
    user = await auth_service.update_profile(db, current_user, user_in)
    return UserResponse.model_validate(user)


@router.post(
    "/password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Change the password",
    responses={
        400: {"description": "Incorrect password or code, or new password not accepted"},
        429: {"description": "Too many failed attempts"},
    },
)
async def change_password(
    body: PasswordChange,
    current_user: CurrentUser,
    session_family: SessionFamily,
    db: DBSession,
) -> Response:
    """Needs the current password, and a code when two-factor authentication is
    enabled. The new password cannot be a common one or the email address.

    Every other session of the user is logged out; this one stays open.
    """
    await auth_service.change_password(db, current_user, body, session_family)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/delete-account",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete the account and all its data",
    responses={
        400: {"description": "Incorrect password or code"},
        429: {"description": "Too many failed attempts"},
    },
)
async def delete_account(
    body: AccountDeletion, current_user: CurrentUser, db: DBSession
) -> Response:
    """Needs the password, and a code when two-factor authentication is enabled.

    It cannot be undone. Every session ends and the cookies are cleared.
    """
    await auth_service.delete_account(db, current_user, body.password, body.code)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookies(response)
    return response


# ------------------------------------------------------------------------------
# Two-factor authentication management
# ------------------------------------------------------------------------------
@router.get(
    "/2fa",
    response_model=TwoFactorStatusResponse,
    summary="Two-factor authentication status",
)
async def get_two_factor_status(
    current_user: CurrentUser, db: DBSession
) -> TwoFactorStatusResponse:
    """Whether 2FA is enabled and how many unused recovery codes are left."""
    remaining = (
        await two_factor_service.remaining_recovery_codes(db, current_user)
        if current_user.two_factor_enabled
        else 0
    )
    return TwoFactorStatusResponse(
        enabled=current_user.two_factor_enabled, recovery_codes_remaining=remaining
    )


@router.post(
    "/2fa/setup",
    response_model=TwoFactorSetupResponse,
    summary="Start enabling two-factor authentication",
    responses={
        400: {"description": "Incorrect password"},
        409: {"description": "Already enabled"},
        503: {"description": "2FA is not configured on the server"},
    },
)
async def setup_two_factor(
    body: PasswordConfirmation, current_user: CurrentUser, db: DBSession
) -> TwoFactorSetupResponse:
    """Create a new secret to add to an authenticator app (QR code or manual key).

    2FA is not active until /auth/2fa/enable receives a code generated with it.
    """
    setup = await two_factor_service.begin_setup(db, current_user, body.password)
    return TwoFactorSetupResponse(**setup._asdict())


@router.post(
    "/2fa/enable",
    response_model=RecoveryCodesResponse,
    summary="Confirm the first code and enable two-factor authentication",
    responses={400: {"description": "Invalid code, or setup not started"}},
)
async def enable_two_factor(
    body: TwoFactorCode,
    current_user: CurrentUser,
    session_family: SessionFamily,
    db: DBSession,
) -> RecoveryCodesResponse:
    """Enable 2FA and return the recovery codes (shown only now).

    Every other session of the user is logged out.
    """
    codes = await two_factor_service.enable(db, current_user, body.code, session_family)
    return RecoveryCodesResponse(recovery_codes=codes)


@router.post(
    "/2fa/disable",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Disable two-factor authentication",
    responses={400: {"description": "Incorrect password or code"}},
)
async def disable_two_factor(
    body: PasswordAndCode,
    current_user: CurrentUser,
    session_family: SessionFamily,
    db: DBSession,
) -> Response:
    """Needs the password and a current code (or a recovery code).

    Every other session of the user is logged out.
    """
    await two_factor_service.disable(
        db, current_user, body.password, body.code, session_family
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/2fa/recovery-codes",
    response_model=RecoveryCodesResponse,
    summary="Replace the recovery codes",
    responses={400: {"description": "Incorrect password or code"}},
)
async def regenerate_recovery_codes(
    body: PasswordAndCode, current_user: CurrentUser, db: DBSession
) -> RecoveryCodesResponse:
    """The previous codes stop working; the new ones are shown only now."""
    codes = await two_factor_service.regenerate_recovery_codes(
        db, current_user, body.password, body.code
    )
    return RecoveryCodesResponse(recovery_codes=codes)
