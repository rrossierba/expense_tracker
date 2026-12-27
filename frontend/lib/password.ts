import { ApiClientError } from "./api-client";
import { twoFactorErrorMessage } from "./two-factor";

export const MIN_PASSWORD_LENGTH = 8;

// Backend messages about registration and passwords, shown in Italian
const MESSAGES: Record<string, string> = {
  "An account with this email already exists": "Esiste già un account con questa email.",
  "This password is too common, choose another one":
    "Questa password è tra le più usate e facili da indovinare: scegline un'altra.",
  "The password cannot be the email address": "La password non può essere l'indirizzo email.",
  "The new password must be different from the current one":
    "La nuova password deve essere diversa da quella attuale.",
  "Authentication code required": "Inserisci il codice dell'app o un codice di recupero.",
};

export function passwordErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    const known = new Map(Object.entries(MESSAGES)).get(error.message);
    if (known) {
      return known;
    }
  }
  return twoFactorErrorMessage(error);
}
