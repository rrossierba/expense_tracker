// Currencies with ECB reference rates, plus the euro. Other ISO 4217 codes
// still work with manual exchange rates.
export const CURRENCIES = [
  "EUR", "USD", "GBP", "CHF", "JPY", "AUD", "BGN", "BRL", "CAD", "CNY", "CZK",
  "DKK", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "KRW", "MXN", "MYR", "NOK",
  "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "ZAR",
] as const;

/** IANA time zones supported by the browser, always including `UTC`. */
export function timeZones(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  const zones = intl.supportedValuesOf?.("timeZone") ?? [];
  return zones.includes("UTC") ? zones : ["UTC", ...zones];
}
