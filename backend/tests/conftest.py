"""Shared fixtures: test settings, a migrated PostgreSQL database rolled
back after each test, an HTTP client on the app, users and security logs.
"""

import os

# SECRET_KEY is required by Settings and has no default. Set a fixed test value
# before any `src` module is imported, so the suite does not depend on a local
# .env file (environment variables take precedence over .env).
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-only-0123456789abcdef"
# Tests never download the ECB exchange rates
os.environ["EXCHANGE_RATES_ECB_ENABLED"] = "false"
os.environ["RECURRING_TRANSACTIONS_ENABLED"] = "false"
os.environ["REFRESH_TOKEN_CLEANUP_ENABLED"] = "false"
# A fresh key per run for the 2FA secrets (never a fixed value in the repository)
from cryptography.fernet import Fernet  # noqa: E402

os.environ["TOTP_ENCRYPTION_KEY"] = Fernet.generate_key().decode()

import json  # noqa: E402
import logging  # noqa: E402
import secrets  # noqa: E402
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator  # noqa: E402
from pathlib import Path  # noqa: E402

import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parents[1]

AuthHeaders = dict[str, str]


# ------------------------------------------------------------------------------
# Database
# ------------------------------------------------------------------------------
@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """PostgreSQL URL for integration tests.

    Uses TEST_DATABASE_URL when set (e.g. a CI service container); otherwise
    starts a throwaway PostgreSQL container with testcontainers. Integration
    tests are skipped when neither is available, so unit tests still run.
    """
    explicit_url = os.environ.get("TEST_DATABASE_URL")
    if explicit_url:
        yield explicit_url
        return

    from testcontainers.community.postgres import PostgresContainer

    try:
        container = PostgresContainer("postgres:16-alpine", driver="asyncpg")
        container.start()
    except Exception as exc:  # Docker not installed or not running
        pytest.skip(f"PostgreSQL for integration tests is not available: {exc}")

    try:
        yield container.get_connection_url()
    finally:
        container.stop()


@pytest.fixture(scope="session")
def migrated_database(database_url: str) -> str:
    """Apply the Alembic migrations once, so the tests also cover the schema."""
    from alembic import command
    from alembic.config import Config

    from src.core.config import settings

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    previous_url = settings.DATABASE_URL
    settings.DATABASE_URL = database_url  # read by migrations/env.py
    try:
        command.upgrade(config, "head")
    finally:
        settings.DATABASE_URL = previous_url
    return database_url


@pytest_asyncio.fixture
async def db_session(migrated_database: str) -> AsyncIterator[AsyncSession]:
    """Session wrapped in a transaction that is rolled back after each test.

    The services call commit(); with join_transaction_mode="create_savepoint"
    those commits only release savepoints, so nothing outlives the test.
    """
    engine = create_async_engine(migrated_database, poolclass=NullPool)
    async with engine.connect() as connection:
        transaction = await connection.begin()
        session = AsyncSession(
            bind=connection,
            expire_on_commit=False,
            autoflush=False,
            join_transaction_mode="create_savepoint",
        )
        try:
            yield session
        finally:
            await session.close()
            await transaction.rollback()
    await engine.dispose()


# ------------------------------------------------------------------------------
# HTTP client and users
# ------------------------------------------------------------------------------
@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncIterator[AsyncClient]:
    """HTTP client on the app, bound to the test's database session.

    Requests go to `https://test/api/v1` with an allowed Origin header, as
    the frontend sends them.
    """
    from src.core.config import settings
    from src.core.database import get_db
    from src.main import app

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        """Replacement of `get_db` that yields the test's session."""
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            # https, because the session cookies are Secure
            base_url="https://test/api/v1",
            # Like the browser frontend: writes with session cookies need an
            # allowed Origin (src/core/csrf.py)
            headers={"Origin": settings.BACKEND_CORS_ORIGINS[0]},
        ) as http_client:
            yield http_client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def reset_rate_limiter() -> Iterator[None]:
    """Clear the in-memory attempt limits before and after every test."""
    from src.core.rate_limit import failure_blocker, rate_limiter

    rate_limiter.reset()
    failure_blocker.reset()
    yield
    rate_limiter.reset()
    failure_blocker.reset()


@pytest.fixture
def create_user(client: AsyncClient) -> Callable[[], Awaitable[AuthHeaders]]:
    """Factory: registers a new user, logs in and returns its auth headers."""

    from src.core.config import settings

    async def _create_user() -> AuthHeaders:
        """Register and log in a random user; return its Authorization header."""
        email = f"user-{secrets.token_hex(6)}@example.com"
        password = secrets.token_urlsafe(16)
        response = await client.post(
            "/auth/register", json={"email": email, "password": password}
        )
        assert response.status_code == 201, response.text
        response = await client.post(
            "/auth/login", json={"email": email, "password": password}
        )
        assert response.status_code == 200, response.text
        access_token = response.cookies[settings.ACCESS_COOKIE_NAME]
        # Keep the shared cookie jar empty: each user is identified by its own
        # Authorization header, which takes precedence over cookies anyway.
        client.cookies.clear()
        return {"Authorization": f"Bearer {access_token}"}

    return _create_user


@pytest_asyncio.fixture
async def auth_headers(
    create_user: Callable[[], Awaitable[AuthHeaders]],
) -> AuthHeaders:
    """Authorization header of a new user, for tests that need only one."""
    return await create_user()


class _ListHandler(logging.Handler):
    """Logging handler that keeps the records in a list."""

    def __init__(self) -> None:
        super().__init__(level=logging.INFO)
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


class SecurityEvents:
    """The security events logged during a test, parsed from their JSON lines."""

    def __init__(self, handler: _ListHandler) -> None:
        self._handler = handler

    @property
    def records(self) -> list[logging.LogRecord]:
        """The log records collected so far."""
        return list(self._handler.records)

    @property
    def lines(self) -> list[str]:
        """The collected events as logged (JSON strings)."""
        return [record.getMessage() for record in self.records]

    def all(self) -> list[dict]:
        """The collected events, parsed."""
        return [json.loads(line) for line in self.lines]

    def named(self, event: str) -> list[dict]:
        """The collected events called `event`, parsed."""
        return [record for record in self.all() if record["event"] == event]


@pytest.fixture
def security_events() -> Iterator[SecurityEvents]:
    """Collects what the `src.security` logger emits. A handler of its own,
    because caplog swaps its handler between the phases of a test."""
    logger = logging.getLogger("src.security")
    previous_level, previous_disabled = logger.level, logger.disabled
    logger.setLevel(logging.INFO)
    # Running the migrations (logging.config.fileConfig in migrations/env.py)
    # disables the loggers that already exist
    logger.disabled = False
    handler = _ListHandler()
    logger.addHandler(handler)
    try:
        yield SecurityEvents(handler)
    finally:
        logger.removeHandler(handler)
        logger.setLevel(previous_level)
        logger.disabled = previous_disabled
