import { ApiClientError } from "./api-client";

export const MIN_PASSWORD_LENGTH = 8;

/** Field of the registration that the backend refused, or null if the error is not about one. */
export function refusedField(error: unknown): "email" | "password" | null {
  if (!(error instanceof ApiClientError)) return null;
  switch (error.message) {
    case "An account with this email already exists":
      return "email";
    case "This password is too common, choose another one":
    case "The password cannot be the email address":
      return "password";
    default:
      return null;
  }
}
