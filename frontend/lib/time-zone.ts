/** Local time of `instant` in `timeZone`, as `YYYY-MM-DDTHH:mm:ss`. */
function localTime(instant: number, timeZone: string): string {
  const date = new Date(instant);
  try {
    // The Swedish format is the ISO one: 2026-12-27 21:30:00
    return date.toLocaleString("sv-SE", { timeZone }).replace(" ", "T");
  } catch {
    return date.toISOString().slice(0, 19); // zone unknown to this browser: UTC, as in todayIn
  }
}

/** Milliseconds between the local time of `timeZone` and UTC at `instant`, in whole seconds. */
function zoneOffset(instant: number, timeZone: string): number {
  return Date.parse(`${localTime(instant, timeZone)}Z`) - instant;
}

/** Instant of a `YYYY-MM-DDTHH:mm` local time in `timeZone`. */
export function instantOf(local: string, timeZone: string = "UTC"): Date {
  const utc = Date.parse(`${local}Z`);
  // Twice, because the offset may change between the two instants
  const guess = utc - zoneOffset(utc, timeZone);
  return new Date(utc - zoneOffset(guess, timeZone));
}

/** Local time of `instant` in `timeZone` as `YYYY-MM-DDTHH:mm`, for datetime inputs. */
export function localInput(instant: Date, timeZone: string = "UTC"): string {
  return localTime(instant.getTime(), timeZone).slice(0, 16);
}
