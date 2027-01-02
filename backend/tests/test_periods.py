"""Calendar period bounds in the user's time zone."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from src.core.periods import day_end, is_valid_timezone, month_bounds, user_zone, year_bounds

ROME = ZoneInfo("Europe/Rome")


def test_month_starts_at_local_midnight() -> None:
    now = datetime(2026, 12, 19, 10, 0, tzinfo=UTC)
    start, end = month_bounds(ROME, now)
    # 1 December 00:00 in Rome (CET, UTC+1) is 30 November 23:00 UTC
    assert start == datetime(2026, 11, 30, 23, 0, tzinfo=UTC)
    assert end == datetime(2026, 12, 31, 22, 59, 59, 999999, tzinfo=UTC)


def test_local_month_differs_from_utc_month_near_midnight() -> None:
    # 31 December 23:30 UTC is already 1 January in Rome
    now = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)
    start, _ = month_bounds(ROME, now)
    assert start.astimezone(ROME) == datetime(2027, 1, 1, tzinfo=ROME)


def test_months_ago_crosses_daylight_saving_time() -> None:
    now = datetime(2026, 12, 19, tzinfo=UTC)
    start, _ = month_bounds(ROME, now, months_ago=5)
    # 1 July is in summer time (CEST, UTC+2)
    assert start == datetime(2026, 6, 30, 22, 0, tzinfo=UTC)


def test_day_ends_at_local_midnight() -> None:
    # 23:30 of 14 June in Rome, then 00:30 of the 15th
    assert day_end(ROME, datetime(2026, 6, 14, 21, 30, tzinfo=UTC)) == datetime(
        2026, 6, 14, 21, 59, 59, 999999, tzinfo=UTC
    )
    assert day_end(ROME, datetime(2026, 6, 14, 22, 30, tzinfo=UTC)) == datetime(
        2026, 6, 15, 21, 59, 59, 999999, tzinfo=UTC
    )


def test_day_end_on_the_days_the_clocks_change() -> None:
    # 29 March 2026 lasts 23 hours in Rome, 25 October 25
    assert day_end(ROME, datetime(2026, 3, 29, 0, 0, tzinfo=UTC)) == datetime(
        2026, 3, 29, 21, 59, 59, 999999, tzinfo=UTC
    )
    assert day_end(ROME, datetime(2026, 10, 25, 0, 0, tzinfo=UTC)) == datetime(
        2026, 10, 25, 22, 59, 59, 999999, tzinfo=UTC
    )


def test_year_bounds() -> None:
    now = datetime(2026, 6, 1, tzinfo=UTC)
    start, end = year_bounds(ROME, now)
    assert start == datetime(2025, 12, 31, 23, 0, tzinfo=UTC)
    assert end.astimezone(ROME).year == 2026


def test_unknown_time_zones_fall_back_to_utc() -> None:
    assert not is_valid_timezone("Mars/Olympus")
    assert not is_valid_timezone("../../etc/passwd")
    assert user_zone("Mars/Olympus") == ZoneInfo("UTC")
    assert user_zone("Europe/Rome") == ROME
