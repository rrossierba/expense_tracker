"""Validation of the settings, in particular of the secrets."""

import pytest
from pydantic import ValidationError

from src.core.config import _LEAKED_SECRET_KEYS, Settings

# Reuse the blocklist instead of repeating the leaked value in another file.
LEAKED_KEY = next(iter(_LEAKED_SECRET_KEYS))


def test_secret_key_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SECRET_KEY", raising=False)

    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(_env_file=None)


def test_secret_key_rejects_short_values() -> None:
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(_env_file=None, SECRET_KEY="too-short")


def test_secret_key_rejects_leaked_value() -> None:
    with pytest.raises(ValidationError, match="published in the repository"):
        Settings(_env_file=None, SECRET_KEY=LEAKED_KEY)


def test_database_url_uses_explicit_url() -> None:
    settings = Settings(
        _env_file=None,
        DATABASE_URL="postgresql+asyncpg://user:password@db:5432/test_db",
    )

    assert settings.ASYNC_DATABASE_URL == (
        "postgresql+asyncpg://user:password@db:5432/test_db"
    )


def test_database_url_is_built_from_postgres_settings() -> None:
    settings = Settings(
        _env_file=None,
        POSTGRES_USER="test_user",
        POSTGRES_PASSWORD="test_password",
        POSTGRES_SERVER="test_db",
        POSTGRES_PORT=5433,
        POSTGRES_DB="test_database",
    )

    assert settings.ASYNC_DATABASE_URL == (
        "postgresql+asyncpg://test_user:test_password@test_db:5433/test_database"
    )


def test_debug_is_off_by_default() -> None:
    assert Settings(_env_file=None).DEBUG is False


def test_debug_is_refused_in_production() -> None:
    with pytest.raises(ValidationError, match="DEBUG must be False"):
        Settings(_env_file=None, ENVIRONMENT="production", DEBUG=True)


def test_api_docs_are_disabled_in_production() -> None:
    assert Settings(_env_file=None, ENVIRONMENT="development").API_DOCS_ENABLED
    assert not Settings(_env_file=None, ENVIRONMENT="production").API_DOCS_ENABLED


# ------------------------------------------------------------------------------
# TOTP_ENCRYPTION_KEY
# ------------------------------------------------------------------------------
def _base_settings(**overrides: object) -> Settings:
    from src.core.config import settings

    return Settings(
        _env_file=None,
        SECRET_KEY=settings.SECRET_KEY,
        **overrides,  # type: ignore[arg-type]
    )


def test_totp_key_is_optional_outside_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TOTP_ENCRYPTION_KEY", raising=False)
    assert _base_settings().TOTP_ENCRYPTION_KEY is None
    assert _base_settings(TOTP_ENCRYPTION_KEY="").TOTP_ENCRYPTION_KEY is None


def test_totp_key_is_required_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TOTP_ENCRYPTION_KEY", raising=False)
    with pytest.raises(ValidationError, match="TOTP_ENCRYPTION_KEY is required"):
        _base_settings(ENVIRONMENT="production")


def test_totp_key_rejects_placeholder_and_invalid_values() -> None:
    with pytest.raises(ValidationError, match="placeholder"):
        _base_settings(TOTP_ENCRYPTION_KEY="CHANGE_ME")
    with pytest.raises(ValidationError, match="Fernet key"):
        _base_settings(TOTP_ENCRYPTION_KEY="not-a-fernet-key")


def test_totp_key_accepts_a_fernet_key() -> None:
    from cryptography.fernet import Fernet

    key = Fernet.generate_key().decode()
    loaded = _base_settings(TOTP_ENCRYPTION_KEY=key).TOTP_ENCRYPTION_KEY
    assert loaded is not None
    assert loaded.get_secret_value() == key
    assert key not in repr(loaded)  # SecretStr keeps it out of logs


def test_validation_errors_do_not_echo_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    from src.core.config import settings

    with pytest.raises(ValidationError) as error:
        Settings(
            _env_file=None,
            SECRET_KEY=settings.SECRET_KEY,
            ENVIRONMENT="production",
            DEBUG=True,
        )
    assert settings.SECRET_KEY not in str(error.value)
