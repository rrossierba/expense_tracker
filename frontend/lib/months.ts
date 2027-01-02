import { instantOf } from "./time-zone";
import { todayIn } from "./utils";

/** The YYYY-MM month `count` months after `month` (before it, if negative). */
export function shiftMonth(month: string, count: number): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

/** The YYYY-MM month of `instant` in the given time zone. */
export function monthIn(timeZone: string | undefined, instant?: Date): string {
  return todayIn(timeZone, instant).slice(0, 7);
}

/** `value` if it is a YYYY-MM month that the API accepts, otherwise null. */
export function validMonth(value: string | null): string | null {
  return value && /^(20\d\d-(0[1-9]|1[0-2])|2100-(0[1-9]|1[0-2]))$/.test(value) ? value : null;
}

/** Last instant of a YYYY-MM-DD day in `timeZone`, for the `end_date` of the API. */
export function dayEnd(day: string, timeZone: string = "UTC"): string {
  return instantOf(`${day}T23:59:59`, timeZone).toISOString().replace(".000Z", ".999999Z");
}

/**
 * First and last instant of a YYYY-MM month in `timeZone`, for the
 * `start_date` and `end_date` of the API, which are both included.
 */
export function monthBounds(month: string, timeZone: string = "UTC") {
  const start = instantOf(`${month}-01T00:00`, timeZone);
  const end = new Date(instantOf(`${shiftMonth(month, 1)}-01T00:00`, timeZone).getTime() - 1);
  return {
    start_date: start.toISOString(),
    // Up to the microsecond, the precision of the database
    end_date: end.toISOString().replace("Z", "999Z"),
  };
}
