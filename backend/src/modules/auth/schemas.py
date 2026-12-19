import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from src.core.periods import is_valid_timezone


def _check_currency(value: str | None) -> str | None:
    if value is None:
        return None
    code = value.upper()
    if not (len(code) == 3 and code.isascii() and code.isalpha()):
        raise ValueError("Currency must be an ISO 4217 code such as EUR or USD")
    return code


def _check_timezone(value: str | None) -> str | None:
    if value is not None and not is_valid_timezone(value):
        raise ValueError("Unknown time zone, use an IANA name such as Europe/Rome")
    return value


class UserBase(BaseModel):
    email: EmailStr
    base_currency: str = Field(default="EUR", min_length=3, max_length=3)
    timezone: str = Field(default="UTC", max_length=64)

    _currency = field_validator("base_currency")(_check_currency)
    _timezone = field_validator("timezone")(_check_timezone)


class UserCreate(UserBase):
    password: str = Field(
        ...,
        min_length=8,
        max_length=128,
        description="Plain user password with minimum 8 characters",
    )


class UserUpdate(BaseModel):
    """Profile preferences. The password is not changed here."""

    base_currency: str | None = Field(default=None, min_length=3, max_length=3)
    timezone: str | None = Field(default=None, max_length=64)

    _currency = field_validator("base_currency")(_check_currency)
    _timezone = field_validator("timezone")(_check_timezone)


class UserResponse(UserBase):
    id: uuid.UUID
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class TokenPayload(BaseModel):
    sub: str
    type: str
    exp: int | None = None


class CsrfTokenResponse(BaseModel):
    csrf_token: str
