import { ApiClientError } from "./api-client";
import type { Messages } from "./i18n/messages";

/** Message for a 429, with the wait in minutes or hours when known. */
function tooManyAttemptsMessage(retryAfter: number | null, t: Messages): string {
  if (retryAfter === null) return t.errors.tooManyAttempts;
  const minutes = Math.ceil(retryAfter / 60);
  return minutes < 60
    ? t.errors.retryInMinutes(minutes)
    : t.errors.retryInHours(Math.ceil(minutes / 60));
}

/**
 * Message to show for a failed request, in the language of `t`. The backend's
 * messages are translated by their exact text; the errors in an Excel file
 * already are in the language of the user.
 */
export function errorMessage(error: unknown, t: Messages): string {
  if (error instanceof ApiClientError) {
    if (error.status === 0) return t.errors.network;
    // The detail is a list of fields, not a text
    if (error.status === 422) return t.errors.invalidData;
    if (error.status === 429) return tooManyAttemptsMessage(error.retryAfter, t);
    const known = new Map(Object.entries(t.apiErrors)).get(error.message);
    if (known) return known;
    if (error.status >= 500) return t.errors.generic;
  }
  return error instanceof Error && error.message ? error.message : t.errors.generic;
}
