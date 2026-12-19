"""Dates of recurring transactions.

Occurrences are computed from the start date, not from the previous
occurrence, so a monthly item started on 31 January falls on 28/29 February
and again on 31 March instead of drifting to the 28th.
"""

from datetime import date

from dateutil.relativedelta import relativedelta

from src.modules.transactions.models import RecurrenceFrequency

_STEPS = {
    RecurrenceFrequency.DAILY: relativedelta(days=1),
    RecurrenceFrequency.WEEKLY: relativedelta(weeks=1),
    RecurrenceFrequency.MONTHLY: relativedelta(months=1),
    RecurrenceFrequency.YEARLY: relativedelta(years=1),
}


def occurrence(start: date, frequency: RecurrenceFrequency, index: int) -> date:
    """The `index`-th occurrence (0 is the start date)."""
    return start + _STEPS[frequency] * index


def next_occurrence(start: date, frequency: RecurrenceFrequency, after: date) -> date:
    """First occurrence strictly after `after`."""
    if after < start:
        return start
    # Jump close to the target, then step: exact for every frequency
    approx_days = {
        RecurrenceFrequency.DAILY: 1,
        RecurrenceFrequency.WEEKLY: 7,
        RecurrenceFrequency.MONTHLY: 28,
        RecurrenceFrequency.YEARLY: 365,
    }[frequency]
    index = max((after - start).days // approx_days - 1, 0)
    while occurrence(start, frequency, index) > after and index > 0:
        index -= 1
    while occurrence(start, frequency, index) <= after:
        index += 1
    return occurrence(start, frequency, index)
