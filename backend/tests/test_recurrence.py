"""Occurrence dates of recurring transactions."""

from datetime import date

from src.modules.transactions.models import RecurrenceFrequency as F
from src.modules.transactions.recurrence import (
    next_occurrence,
    occurrence,
    occurrences_between,
)


def test_monthly_from_the_31st_does_not_drift() -> None:
    start = date(2026, 1, 31)
    assert [occurrence(start, F.MONTHLY, i) for i in range(4)] == [
        date(2026, 1, 31),
        date(2026, 2, 28),
        date(2026, 3, 31),
        date(2026, 4, 30),
    ]
    assert next_occurrence(start, F.MONTHLY, date(2026, 2, 28)) == date(2026, 3, 31)


def test_next_occurrence_for_each_frequency() -> None:
    start = date(2024, 2, 29)
    assert next_occurrence(start, F.DAILY, date(2026, 12, 19)) == date(2026, 12, 20)
    assert next_occurrence(start, F.WEEKLY, start) == date(2024, 3, 7)
    assert next_occurrence(start, F.YEARLY, start) == date(2025, 2, 28)
    assert next_occurrence(start, F.YEARLY, date(2027, 6, 1)) == date(2028, 2, 29)


def test_next_occurrence_before_start_is_the_start() -> None:
    assert next_occurrence(date(2027, 1, 1), F.MONTHLY, date(2026, 1, 1)) == date(2027, 1, 1)


def test_next_occurrence_matches_stepping_one_by_one() -> None:
    start = date(2025, 1, 31)
    for frequency in F:
        current = start
        for _ in range(60):
            following = next_occurrence(start, frequency, current)
            assert following > current
            current = following
        assert current == occurrence(start, frequency, 60)


def test_occurrences_between_include_both_ends() -> None:
    start = date(2026, 1, 31)
    first, last = date(2026, 4, 30), date(2026, 6, 30)
    expected = [date(2026, 4, 30), date(2026, 5, 31), date(2026, 6, 30)]
    # Whether the next due date is long past or the first of the period
    for next_due in (start, first):
        assert list(occurrences_between(start, F.MONTHLY, next_due, first, last)) == expected
    assert list(occurrences_between(start, F.MONTHLY, date(2026, 7, 31), first, last)) == []
