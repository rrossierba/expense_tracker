"""In-memory sliding-window rate limiter.

State lives in the process: it resets on restart and is not shared between
workers. That is enough for a single instance; with several workers or
replicas, move the counters to a shared store such as Redis.
"""

import time
from collections import defaultdict, deque

from fastapi import Request

from src.core.config import settings
from src.core.exceptions import TooManyRequestsException


class SlidingWindowRateLimiter:
    _SWEEP_EVERY = 1000  # hits between removals of idle keys

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._hits_since_sweep = 0

    def retry_after(self, key: str, limit: int, window: int) -> int | None:
        """Seconds to wait if `key` already used `limit` hits in `window`, else None."""
        now = time.monotonic()
        hits = self._hits.get(key)
        if not hits:
            return None
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) < limit:
            return None
        return max(1, int(hits[0] + window - now) + 1)

    def hit(self, key: str, window: int) -> None:
        self._hits[key].append(time.monotonic())
        self._hits_since_sweep += 1
        if self._hits_since_sweep >= self._SWEEP_EVERY:
            self._sweep(window)

    def reset(self, key: str | None = None) -> None:
        if key is None:
            self._hits.clear()
        else:
            self._hits.pop(key, None)

    def check(self, key: str, limit: int, window: int) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return
        retry_after = self.retry_after(key, limit, window)
        if retry_after is not None:
            raise TooManyRequestsException(retry_after)

    def _sweep(self, window: int) -> None:
        cutoff = time.monotonic() - max(
            window,
            settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
            settings.REGISTER_RATE_LIMIT_WINDOW_SECONDS,
            settings.TWO_FACTOR_RATE_LIMIT_WINDOW_SECONDS,
        )
        for key in [k for k, hits in self._hits.items() if not hits or hits[-1] <= cutoff]:
            del self._hits[key]
        self._hits_since_sweep = 0


rate_limiter = SlidingWindowRateLimiter()


def client_ip(request: Request) -> str:
    """Address of the direct peer. Behind a reverse proxy, configure the server
    to trust its forwarded headers, or every client shares the proxy's IP."""
    return request.client.host if request.client else "unknown"
