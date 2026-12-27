import { ApiClientError } from "./api-client";

// Backend messages for the login and two-factor flows, shown in Italian
const MESSAGES: Record<string, string> = {
  "Invalid email or password": "Email o password non corretta.",
  "Incorrect password": "Password non corretta.",
  "Invalid authentication code": "Codice non valido o già usato.",
  "Login expired, sign in again": "Accesso scaduto: inserisci di nuovo email e password.",
  "Start the two-factor setup first": "Avvia di nuovo l'attivazione.",
  "Two-factor authentication is already enabled": "La verifica in due passaggi è già attiva.",
  "Two-factor authentication is not enabled": "La verifica in due passaggi non è attiva.",
};

/** Italian message for a 429, with the wait in minutes or hours when known. */
function tooManyAttemptsMessage(retryAfter: number | null): string {
  if (retryAfter === null) {
    return "Troppi tentativi: riprova più tardi.";
  }
  const minutes = Math.ceil(retryAfter / 60);
  if (minutes < 60) {
    return `Troppi tentativi: riprova tra ${minutes === 1 ? "un minuto" : `${minutes} minuti`}.`;
  }
  const hours = Math.ceil(minutes / 60);
  return `Troppi tentativi: riprova tra circa ${hours === 1 ? "un'ora" : `${hours} ore`}.`;
}

/** Italian message for an error of a two-factor operation, for display in forms. */
export function twoFactorErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 429) {
      return tooManyAttemptsMessage(error.retryAfter);
    }
    if (error.status === 503) {
      return "La verifica in due passaggi non è disponibile su questo server.";
    }
    const known = new Map(Object.entries(MESSAGES)).get(error.message);
    if (known) {
      return known;
    }
  }
  return error instanceof Error ? error.message : "Operazione non riuscita.";
}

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
