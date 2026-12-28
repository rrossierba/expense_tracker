import { ApiClientError } from "./api-client";

/**
 * True if the two-factor login step failed because the login ticket expired
 * and the user must enter email and password again.
 */
export function isLoginExpired(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    error.status === 401 &&
    error.message === "Login expired, sign in again"
  );
}
