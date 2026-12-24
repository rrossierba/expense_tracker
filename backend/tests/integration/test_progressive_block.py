"""Blocks that grow with repeated failures (src/core/rate_limit.py)."""

import asyncio
import secrets

import pytest
from httpx import AsyncClient

from src.core import rate_limit
from src.core.config import settings
from src.core.exceptions import TooManyRequestsException
from src.core.rate_limit import ProgressiveBlocker

KEY = "2fa:user:test"
LIMIT, FIRST, LONGEST = 5, 900, 14400


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def monotonic(self) -> float:
        return self.now


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> FakeClock:
    fake = FakeClock()
    monkeypatch.setattr(rate_limit, "time", fake)
    return fake


def _fail(blocker: ProgressiveBlocker) -> None:
    blocker.attempt(KEY, LIMIT, FIRST, LONGEST)


def _wait(blocker: ProgressiveBlocker) -> int:
    """Seconds left in the current block, 0 if there is none."""
    try:
        blocker.check(KEY)
    except TooManyRequestsException as exc:
        assert exc.headers is not None
        return int(exc.headers["Retry-After"]) - 1  # rounded up by one second
    return 0


def test_blocks_double_up_to_the_longest(clock: FakeClock) -> None:
    blocker = ProgressiveBlocker()
    for _ in range(LIMIT - 1):
        _fail(blocker)
        assert _wait(blocker) == 0

    waits = []
    for _ in range(7):
        _fail(blocker)
        waits.append(_wait(blocker))
        clock.now += waits[-1]
    assert waits == [900, 1800, 3600, 7200, 14400, 14400, 14400]


def test_attempts_during_a_block_do_not_extend_it(clock: FakeClock) -> None:
    blocker = ProgressiveBlocker()
    for _ in range(LIMIT):
        _fail(blocker)
    clock.now += FIRST - 10
    for _ in range(20):
        with pytest.raises(TooManyRequestsException):
            _fail(blocker)
    assert _wait(blocker) == 10


def test_success_and_a_quiet_day_start_over(clock: FakeClock) -> None:
    blocker = ProgressiveBlocker()
    for _ in range(LIMIT):
        _fail(blocker)
    blocker.reset(KEY)
    _fail(blocker)
    assert _wait(blocker) == 0

    for _ in range(LIMIT - 1):
        _fail(blocker)
    clock.now += settings.FAILURE_MEMORY_SECONDS
    _fail(blocker)
    assert _wait(blocker) == 0


def test_forgotten_keys_are_removed(
    clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ProgressiveBlocker, "_SWEEP_EVERY", 2)
    blocker = ProgressiveBlocker()
    _fail(blocker)
    clock.now += settings.FAILURE_MEMORY_SECONDS
    blocker.attempt("login:email:other@example.com", LIMIT, FIRST, LONGEST)
    assert list(blocker._failures) == ["login:email:other@example.com"]


def test_a_year_of_guessing_codes_stays_under_one_percent(clock: FakeClock) -> None:
    """Best case for the attacker: never idle, or a pause to be forgotten."""
    year = 365 * 86400
    codes_valid_at_once = 3  # the current time step and one on each side

    def guesses(before_pausing: int | None) -> int:
        blocker, count, start = ProgressiveBlocker(), 0, clock.now
        while clock.now - start < year:
            blocker.attempt(
                KEY,
                settings.TWO_FACTOR_MAX_FAILURES,
                settings.TWO_FACTOR_RATE_LIMIT_WINDOW_SECONDS,
                settings.TWO_FACTOR_MAX_BLOCK_SECONDS,
            )
            count += 1
            pause = before_pausing is not None and count % before_pausing == 0
            clock.now += settings.FAILURE_MEMORY_SECONDS if pause else _wait(blocker)
        return count

    most = max(guesses(pause) for pause in [None, *range(4, 16)])
    assert most * codes_valid_at_once / 1_000_000 < 0.01


async def test_login_block_grows_and_a_login_clears_it(
    client: AsyncClient, clock: FakeClock
) -> None:
    credentials = {
        "email": f"block-{secrets.token_hex(6)}@example.com",
        "password": secrets.token_urlsafe(16),
    }
    assert (await client.post("/auth/register", json=credentials)).status_code == 201
    wrong = {**credentials, "password": "wrong-password"}

    async def blocked_for() -> int:
        response = await client.post("/auth/login", json=credentials)
        assert response.status_code == 429
        return int(response.headers["Retry-After"]) - 1

    for _ in range(settings.LOGIN_MAX_FAILURES_PER_EMAIL):
        assert (await client.post("/auth/login", json=wrong)).status_code == 401
    first = await blocked_for()
    assert first == settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS

    clock.now += first
    assert (await client.post("/auth/login", json=wrong)).status_code == 401
    second = await blocked_for()
    assert second == 2 * first

    clock.now += second
    assert (await client.post("/auth/login", json=credentials)).status_code == 200
    assert (await client.post("/auth/login", json=wrong)).status_code == 401
    assert (await client.post("/auth/login", json=wrong)).status_code == 401


async def test_parallel_attempts_cannot_exceed_the_limit(clock: FakeClock) -> None:
    blocker = ProgressiveBlocker()
    verified = 0

    async def guess() -> None:
        nonlocal verified
        _fail(blocker)
        await asyncio.sleep(0)  # the verification awaits the database
        verified += 1

    results = await asyncio.gather(*(guess() for _ in range(50)), return_exceptions=True)
    assert verified == LIMIT
    assert sum(isinstance(r, TooManyRequestsException) for r in results) == 50 - LIMIT
