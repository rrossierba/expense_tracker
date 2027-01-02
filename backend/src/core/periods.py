"""Calendar periods (month, year) in the user's own time zone.

A month for a user in Europe/Rome starts at local midnight of the 1st, which is
22:00 or 23:00 UTC of the previous day. Bounds are returned as aware UTC
datetimes, ready for queries on `timestamptz` columns, and are inclusive:
`end` is one microsecond before the next period starts (the resolution of
PostgreSQL timestamps), so `date >= start AND date <= end` covers the period
exactly.
"""

from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from typing import Annotated
from zoneinfo import ZoneInfo, available_timezones

from dateutil.relativedelta import relativedelta
from pydantic import AfterValidator, Field
from sqlalchemy import Date, Label, cast, func
from sqlalchemy.orm import InstrumentedAttribute

_ONE_MICROSECOND = timedelta(microseconds=1)

# Dates accepted from clients. Extreme ones overflow when converted between time
# zones or moved to the next occurrence. Responses are not limited, so rows
# saved before this check can still be read.
MIN_DATE = date(2000, 1, 1)
MAX_DATE = date(2100, 12, 31)


def _check_datetime_range(value: datetime) -> datetime:
    """Accept MIN_DATE to MAX_DATE, with a day of margin for the time zone.

    Raises:
        ValueError: if the date is out of range.
    """
    margin = timedelta(days=1)
    if not MIN_DATE - margin <= value.date() <= MAX_DATE + margin:
        raise ValueError(f"The date must be between {MIN_DATE} and {MAX_DATE}")
    return value


InputDate = Annotated[date, Field(ge=MIN_DATE, le=MAX_DATE)]
InputDateTime = Annotated[datetime, AfterValidator(_check_datetime_range)]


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


def local_day(column: InstrumentedAttribute[datetime], tz: ZoneInfo) -> Label[date]:
    """SQL expression, to select and group by, of the day of `column` in `tz`."""
    return cast(func.timezone(tz.key, column), Date).label("local_day")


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


def day_end(tz: ZoneInfo, now: datetime | None = None) -> datetime:
    """Last UTC instant of the local day containing `now`.

    Transactions dated later are planned: they are not yet in balances and totals.
    """
    local = _local_now(tz, now)
    start = datetime(local.year, local.month, local.day, tzinfo=tz)
    return _to_utc_bounds(start, start + timedelta(days=1))[1]


def year_bounds(tz: ZoneInfo, now: datetime | None = None) -> tuple[datetime, datetime]:
    """UTC bounds of the local calendar year containing `now`."""
    local = _local_now(tz, now)
    start = datetime(local.year, 1, 1, tzinfo=tz)
    return _to_utc_bounds(start, start + relativedelta(years=1))
