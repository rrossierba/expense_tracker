"""Application settings, read from the environment or a `.env` file.

Secrets have no default and invalid values stop the app at startup;
validation errors never echo the received values.
"""

from functools import lru_cache
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import Field, SecretStr, computed_field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Keys that were committed to the repository: anyone can sign tokens with them.
_LEAKED_SECRET_KEYS = frozenset(
    {"6181564646995860cef7a7254d221a12d100906efcdd25e39d6c744f10d8a927"}
)


class Settings(BaseSettings):
    """
    Central configuration of the application loaded from environment variables or .env file.
    """

    # 1. General Application Info
    PROJECT_NAME: str = Field(
        default="Expense Tracker API",
        description="Name of the application",
    )
    VERSION: str = Field(
        default="0.1.0",
        description="Application semantic version",
    )
    API_V1_PREFIX: str = Field(
        default="/api/v1",
        description="Prefix for API version 1 routes",
    )
    ENVIRONMENT: Literal["development", "staging", "production"] = Field(
        default="development",
        description="Current deployment environment",
    )
    DEBUG: bool = Field(
        default=False,
        description=(
            "Enable debug mode: detailed error traces and SQL query logging. "
            "Off by default and refused in production"
        ),
    )

    @model_validator(mode="after")
    def forbid_debug_in_production(self) -> "Settings":
        """Refuse DEBUG in production: it exposes error traces and SQL queries.

        Raises:
            ValueError: if ENVIRONMENT is production and DEBUG is on.
        """
        if self.ENVIRONMENT == "production" and self.DEBUG:
            raise ValueError("DEBUG must be False when ENVIRONMENT is production")
        return self

    @property
    def API_DOCS_ENABLED(self) -> bool:
        """Interactive docs and the OpenAPI schema are not exposed in production."""
        return self.ENVIRONMENT != "production"

    # 2. CORS (Cross-Origin Resource Sharing)
    BACKEND_CORS_ORIGINS: list[str] = Field(
        default=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        description="Allowed origins for CORS requests (e.g. Next.js frontend)",
    )

    # 3. Database PostgreSQL
    POSTGRES_SERVER: str = Field(
        default="localhost",
        description="PostgreSQL server hostname",
    )
    POSTGRES_PORT: int = Field(
        default=5432,
        ge=1,
        le=65535,
        description="PostgreSQL port number",
    )
    POSTGRES_USER: str = Field(
        default="postgres",
        description="PostgreSQL database user",
    )
    POSTGRES_PASSWORD: str = Field(
        default="postgres",
        description="PostgreSQL database password",
    )
    POSTGRES_DB: str = Field(
        default="expense_tracker",
        description="PostgreSQL database name",
    )
    DATABASE_URL: str | None = Field(
        default=None,
        description="Full connection URL (overrides individual postgres settings if set)",
    )

    @computed_field  # type: ignore[prop-decorator]  # documented pydantic + mypy limitation
    @property
    def ASYNC_DATABASE_URL(self) -> str:
        """
        Calculates connection URL for SQLAlchemy with asyncpg driver.
        """
        if self.DATABASE_URL:
            return self.DATABASE_URL
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    # 4. Security & JWT
    SECRET_KEY: str = Field(
        ...,
        min_length=32,
        description=(
            "Cryptographic secret key for signing JWT tokens. Required, no default: "
            'generate one with `python -c "import secrets; print(secrets.token_hex(32))"`'
        ),
    )

    @field_validator("SECRET_KEY")
    @classmethod
    def reject_leaked_secret_key(cls, value: str) -> str:
        """Refuse a SECRET_KEY that was published in the repository history.

        Raises:
            ValueError: if the value is one of the leaked keys.
        """
        if value in _LEAKED_SECRET_KEYS:
            raise ValueError(
                "SECRET_KEY uses a value published in the repository history; "
                "generate a new one"
            )
        return value
    ALGORITHM: str = Field(
        default="HS256",
        description="JWT cryptographic signing algorithm",
    )
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(
        default=60,
        gt=0,
        description="Expiration time in minutes for access tokens",
    )
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(
        default=7,
        gt=0,
        description="Expiration time in days for refresh tokens",
    )
    REFRESH_TOKEN_REUSE_GRACE_SECONDS: int = Field(
        default=10,
        ge=0,
        description=(
            "A refresh token that was just rotated is still accepted for this many "
            "seconds (concurrent refreshes from several tabs). Later reuse is treated "
            "as theft and revokes the whole session"
        ),
    )

    # Session cookies (HttpOnly: never readable by JavaScript)
    ACCESS_COOKIE_NAME: str = Field(default="et_access")
    REFRESH_COOKIE_NAME: str = Field(default="et_refresh")
    COOKIE_SECURE: bool = Field(
        default=True,
        description="Send session cookies only over HTTPS. Disable only for local HTTP development",
    )
    COOKIE_SAMESITE: Literal["lax", "strict"] = Field(
        default="lax",
        description="SameSite attribute of the session cookies (CSRF protection)",
    )
    COOKIE_DOMAIN: str | None = Field(
        default=None,
        description="Cookie domain; leave unset to bind cookies to the API host",
    )

    # Rate limiting (in memory, per process)
    RATE_LIMIT_ENABLED: bool = Field(default=True)
    LOGIN_MAX_ATTEMPTS_PER_IP: int = Field(
        default=20, gt=0, description="Login attempts per client IP per window"
    )
    LOGIN_MAX_FAILURES_PER_EMAIL: int = Field(
        default=5, gt=0, description="Failed logins per email before the first block"
    )
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = Field(
        default=900, gt=0, description="Window of the IP limit, and first block of an email"
    )
    LOGIN_MAX_BLOCK_SECONDS: int = Field(
        default=3600,
        gt=0,
        description=(
            "Longest block of an email. Anyone who knows the address can cause it, "
            "so it is shorter than the 2FA one"
        ),
    )
    FAILURE_MEMORY_SECONDS: int = Field(
        default=86400,
        gt=0,
        description="Failed logins and codes are forgotten after this long without a new one",
    )
    REGISTER_MAX_ATTEMPTS_PER_IP: int = Field(
        default=10, gt=0, description="Registrations per client IP per window"
    )
    REGISTER_RATE_LIMIT_WINDOW_SECONDS: int = Field(default=3600, gt=0)

    # Two-factor authentication (TOTP)
    TOTP_ENCRYPTION_KEY: SecretStr | None = Field(
        default=None,
        description=(
            "Fernet key that encrypts the users' TOTP secrets in the database. Separate "
            "from SECRET_KEY and required in production; without it 2FA cannot be set "
            "up. Generate one with `python -c \"from cryptography.fernet import Fernet; "
            'print(Fernet.generate_key().decode())"`. Losing or changing it locks out '
            "every user who has 2FA enabled"
        ),
    )
    TOTP_ISSUER: str = Field(
        default="Expense Tracker",
        description="Name shown in authenticator apps next to the account email",
    )
    TWO_FACTOR_COOKIE_NAME: str = Field(default="et_2fa")
    TWO_FACTOR_LOGIN_TICKET_MINUTES: int = Field(
        default=5,
        gt=0,
        description="Time to enter the code after the password was accepted",
    )
    TWO_FACTOR_MAX_FAILURES: int = Field(
        default=5, gt=0, description="Wrong 2FA codes per user before the first block"
    )
    TWO_FACTOR_RATE_LIMIT_WINDOW_SECONDS: int = Field(
        default=900, gt=0, description="First block after too many wrong codes"
    )
    TWO_FACTOR_MAX_BLOCK_SECONDS: int = Field(
        default=14400, gt=0, description="Longest block after repeated wrong codes"
    )

    @field_validator("TOTP_ENCRYPTION_KEY")
    @classmethod
    def check_totp_encryption_key(cls, value: SecretStr | None) -> SecretStr | None:
        """Validate TOTP_ENCRYPTION_KEY as a real Fernet key.

        An empty value counts as unset and becomes None.

        Raises:
            ValueError: if the key is still the placeholder or is not a valid
                Fernet key. The message does not include the value.
        """
        if value is None or not value.get_secret_value():
            return None
        key = value.get_secret_value()
        if "CHANGE_ME" in key.upper():
            raise ValueError("TOTP_ENCRYPTION_KEY is still the placeholder; generate a key")
        try:
            Fernet(key.encode())
        except ValueError:
            raise ValueError(
                "TOTP_ENCRYPTION_KEY must be a Fernet key (32 url-safe base64-encoded bytes)"
            ) from None
        return value

    @model_validator(mode="after")
    def require_totp_key_in_production(self) -> "Settings":
        """Require TOTP_ENCRYPTION_KEY in production, where 2FA must be available.

        Raises:
            ValueError: if ENVIRONMENT is production and the key is unset.
        """
        if self.ENVIRONMENT == "production" and self.TOTP_ENCRYPTION_KEY is None:
            raise ValueError("TOTP_ENCRYPTION_KEY is required when ENVIRONMENT is production")
        return self

    @property
    def REFRESH_COOKIE_PATH(self) -> str:
        """The refresh cookie is only sent to the auth endpoints that need it."""
        return f"{self.API_V1_PREFIX}/auth"

    # 5. Background jobs
    RECURRING_TRANSACTIONS_ENABLED: bool = Field(
        default=True,
        description="Create due recurring transactions (auto_create) every hour",
    )
    REFRESH_TOKEN_CLEANUP_ENABLED: bool = Field(
        default=True,
        description="Delete expired refresh tokens at startup and once a day",
    )

    # 6. Exchange rates
    EXCHANGE_RATES_ECB_ENABLED: bool = Field(
        default=True,
        description=(
            "Download the ECB euro reference rates at startup and every 6 hours. "
            "Without them only manual rates are used for conversions"
        ),
    )

    # Settings Configuration
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
        # Validation errors must not echo the values: they include secrets
        hide_input_in_errors=True,
    )


@lru_cache
def get_settings() -> Settings:
    """
    Returns cached singleton instance of Settings.
    Supports overrides in tests via dependency injection.
    """
    return Settings()


settings = get_settings()