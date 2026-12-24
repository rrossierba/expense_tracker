import type { RecurrenceFrequency } from "../types/transaction";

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
 * How many movements the backend creates right away for an active automatic
 * item: one for each occurrence from `next` to `today`, both included.
 *
 * All dates are `YYYY-MM-DD`. The occurrence at `next` counts even if it is
 * past `end`, as in the backend, which checks the end date only afterwards.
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
