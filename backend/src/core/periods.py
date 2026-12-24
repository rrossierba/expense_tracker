"""Calendar periods (month, year) in the user's own time zone.

A month for a user in Europe/Rome starts at local midnight of the 1st, which is
22:00 or 23:00 UTC of the previous day. Bounds are returned as aware UTC
datetimes, ready for queries on `timestamptz` columns, and are inclusive:
`end` is one microsecond before the next period starts (the resolution of
PostgreSQL timestamps), so `date >= start AND date <= end` covers the period
exactly.
"""

from datetime import UTC, datetime, timedelta
from functools import lru_cache
from zoneinfo import ZoneInfo, available_timezones

from dateutil.relativedelta import relativedelta

_ONE_MICROSECOND = timedelta(microseconds=1)


@lru_cache(maxsize=1)
def _known_timezones() -> frozenset[str]:
    """IANA time zone names available on this system (cached)."""
    return frozenset(available_timezones())


def is_valid_timezone(name: str) -> bool:
    """True if `name` is a known IANA time zone, e.g. `Europe/Rome`."""
    return name in _known_timezones()


def user_zone(name: str | None) -> ZoneInfo:
    """ZoneInfo for a stored time zone name, UTC if it is missing or unknown."""
    if name and is_valid_timezone(name):
        return ZoneInfo(name)
    return ZoneInfo("UTC")


def _local_now(tz: ZoneInfo, now: datetime | None) -> datetime:
    """`now` (default: the current time) converted to the zone `tz`."""
    return (now or datetime.now(UTC)).astimezone(tz)


def _to_utc_bounds(local_start: datetime, local_next: datetime) -> tuple[datetime, datetime]:
    """Inclusive UTC bounds of the period from `local_start` up to `local_next`."""
    return (
        local_start.astimezone(UTC),
        local_next.astimezone(UTC) - _ONE_MICROSECOND,
    )


def month_bounds(
    tz: ZoneInfo, now: datetime | None = None, months_ago: int = 0
) -> tuple[datetime, datetime]:
    """UTC bounds of the local calendar month `months_ago` months before `now`."""
    local = _local_now(tz, now)
    start = datetime(local.year, local.month, 1, tzinfo=tz) - relativedelta(
        months=months_ago
    )
    return _to_utc_bounds(start, start + relativedelta(months=1))


def year_bounds(tz: ZoneInfo, now: datetime | None = None) -> tuple[datetime, datetime]:
    """UTC bounds of the local calendar year containing `now`."""
    local = _local_now(tz, now)
    start = datetime(local.year, 1, 1, tzinfo=tz)
    return _to_utc_bounds(start, start + relativedelta(years=1))
