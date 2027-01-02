import type { RecurrenceFrequency, RecurringTransaction } from "../types/transaction";

/**
 * The `index`-th occurrence (0 is the start date), in UTC. Same rule as the
 * backend (`recurrence.py`): counted from the start date, on the last day of
 * the months that are too short.
 */
function occurrence(start: string, frequency: RecurrenceFrequency, index: number): string {
  const date = new Date(`${start}T00:00:00Z`);
  if (frequency === "DAILY" || frequency === "WEEKLY") {
    date.setUTCDate(date.getUTCDate() + index * (frequency === "DAILY" ? 1 : 7));
  } else {
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + index * (frequency === "MONTHLY" ? 1 : 12));
    // The day overflowed into the next month: go back to the last day
    if (date.getUTCDate() !== day) date.setUTCDate(0);
  }
  return date.toISOString().slice(0, 10);
}

/**
 * How many occurrences of an active item are due: the ones from `next` to
 * `today`, both included. The backend records them right away if it is automatic.
 *
 * All dates are `YYYY-MM-DD`, and `next` is not after `end`: the backend
 * refuses to activate a finished item.
 */
export function dueOccurrences(
  item: { start: string; next: string; end: string | null; frequency: RecurrenceFrequency },
  today: string
): number {
  if (item.next > today) return 0;
  let count = 1;
  for (let index = 1; ; index += 1) {
    const date = occurrence(item.start, item.frequency, index);
    if (date > today || (item.end !== null && date > item.end)) return count;
    if (date > item.next) count += 1;
  }
}

/** How many occurrences of `item` up to `today` wait for the user to confirm or skip them. */
export function toConfirm(item: RecurringTransaction, today: string): number {
  if (!item.is_active || item.auto_create) return 0;
  return dueOccurrences(
    {
      start: item.start_date,
      next: item.next_execution_date,
      end: item.end_date ?? null,
      frequency: item.frequency,
    },
    today
  );
}
