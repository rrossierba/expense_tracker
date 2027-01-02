"""Request and response schemas of authentication and the user profile."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from src.core.languages import DEFAULT_LANGUAGE, Language
from src.core.password_policy import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH
from src.core.periods import is_valid_timezone


def _check_currency(value: str | None) -> str | None:
    """Normalize a currency code to upper case; None passes through.

    Raises:
        ValueError: if it is not three ASCII letters.
    """
    if value is None:
        return None
    code = value.upper()
    if not (len(code) == 3 and code.isascii() and code.isalpha()):
        raise ValueError("Currency must be an ISO 4217 code such as EUR or USD")
    return code


def _check_timezone(value: str | None) -> str | None:
    """Accept only IANA time zone names; None passes through.

    Raises:
        ValueError: if the time zone is unknown.
    """
    if value is not None and not is_valid_timezone(value):
        raise ValueError("Unknown time zone, use an IANA name such as Europe/Rome")
    return value


class UserBase(BaseModel):
    """Profile fields shared by registration and responses."""

    email: EmailStr
    base_currency: str = Field(default="EUR", min_length=3, max_length=3)
    timezone: str = Field(default="UTC", max_length=64)
    language: Language = DEFAULT_LANGUAGE

    _currency = field_validator("base_currency")(_check_currency)
    _timezone = field_validator("timezone")(_check_timezone)


class UserCreate(UserBase):
    """Data to register a new user."""

    password: str = Field(
        ...,
        min_length=MIN_PASSWORD_LENGTH,
        max_length=MAX_PASSWORD_LENGTH,
        description="Plain user password with minimum 8 characters",
    )


class UserUpdate(BaseModel):
    """Profile preferences. The password is not changed here."""

    base_currency: str | None = Field(default=None, min_length=3, max_length=3)
    timezone: str | None = Field(default=None, max_length=64)
    language: Language | None = None

    _currency = field_validator("base_currency")(_check_currency)
    _timezone = field_validator("timezone")(_check_timezone)


class UserResponse(UserBase):
    """The user's profile. Never includes the password or 2FA secrets."""

    id: uuid.UUID
    is_active: bool
    two_factor_enabled: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserLogin(BaseModel):
    """Credentials of the first login step."""

    email: EmailStr
    password: str = Field(..., max_length=128)


class TokenPayload(BaseModel):
    """Standard claims of the JWTs issued by the API."""

    sub: str
    type: str
    exp: int | None = None


class CsrfTokenResponse(BaseModel):
    """CSRF token of the current session, for the X-CSRF-Token header."""

    csrf_token: str


# ------------------------------------------------------------------------------
# Two-factor authentication
# ------------------------------------------------------------------------------
class TwoFactorChallengeResponse(BaseModel):
    """Password accepted; the session starts after POST /auth/login/2fa."""

    two_factor_required: Literal[True] = True


class TwoFactorCode(BaseModel):
    """A code that confirms the second factor."""

    code: str = Field(
        ...,
        min_length=6,
        max_length=32,
        description="6-digit code from the authenticator app, or a recovery code",
    )


class PasswordConfirmation(BaseModel):
    """The current password, asked again for sensitive changes."""

    password: str = Field(..., min_length=1, max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(
        ...,
        min_length=MIN_PASSWORD_LENGTH,
        max_length=MAX_PASSWORD_LENGTH,
        description="New password: at least 8 characters, not a common password",
    )
    code: str | None = Field(
        default=None,
        min_length=6,
        max_length=32,
        description="Required with two-factor authentication: a current or recovery code",
    )


class AccountDeletion(PasswordConfirmation):
    """Confirms the deletion of the account and of all its data."""

    code: str | None = Field(
        default=None,
        min_length=6,
        max_length=32,
        description="Required with two-factor authentication: a current or recovery code",
    )


class PasswordAndCode(PasswordConfirmation, TwoFactorCode):
    """Password and second factor, both needed for sensitive 2FA changes."""

    pass


class TwoFactorSetupResponse(BaseModel):
    """A new TOTP secret, to add to an authenticator app."""

    secret: str = Field(description="Base32 secret, for manual entry in the app")
    otpauth_uri: str
    qr_code_svg: str = Field(description="The otpauth URI as an SVG QR code (data URI)")


class RecoveryCodesResponse(BaseModel):
    """Newly generated one-time recovery codes."""

    recovery_codes: list[str] = Field(description="Shown only once: store them safely")


class TwoFactorStatusResponse(BaseModel):
    """2FA state of the current user."""

    enabled: bool
    recovery_codes_remaining: int
