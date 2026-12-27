import { todayIn } from "./utils";

/** Milliseconds between the local time of `timeZone` and UTC at `instant`. */
function zoneOffset(instant: number, timeZone: string): number {
  try {
    // The Swedish format is the ISO one: 2026-12-27 21:30:00
    const local = new Date(instant).toLocaleString("sv-SE", { timeZone });
    return Date.parse(`${local.replace(" ", "T")}Z`) - instant;
  } catch {
    return 0; // zone unknown to this browser: UTC, as in todayIn
  }
}

/** Instant of the midnight that starts a YYYY-MM-DD day in `timeZone`. */
function localMidnight(day: string, timeZone: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  // Twice, because the offset may change between the two instants
  const guess = utc - zoneOffset(utc, timeZone);
  return utc - zoneOffset(guess, timeZone);
}

/** The YYYY-MM month `count` months after `month` (before it, if negative). */
export function shiftMonth(month: string, count: number): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

/** The YYYY-MM month of `instant` in the given time zone. */
export function monthIn(timeZone: string | undefined, instant?: Date): string {
  return todayIn(timeZone, instant).slice(0, 7);
}

/**
 * First and last instant of a YYYY-MM month in `timeZone`, for the
 * `start_date` and `end_date` of the API, which are both included.
 */
export function monthBounds(month: string, timeZone: string = "UTC") {
  const start = new Date(localMidnight(`${month}-01`, timeZone));
  const end = new Date(localMidnight(`${shiftMonth(month, 1)}-01`, timeZone) - 1);
  return {
    start_date: start.toISOString(),
    // Up to the microsecond, the precision of the database
    end_date: end.toISOString().replace("Z", "999Z"),
  };
}
