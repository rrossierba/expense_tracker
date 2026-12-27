import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Join class names, resolving conflicting Tailwind classes (the last one wins). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Format an amount as currency with two decimals; invalid amounts show as `0,00 €`. */
export function formatCurrency(
  amount: number | string,
  currency: string = "EUR",
  locale: string = "it-IT"
): string {
  const numericAmount = typeof amount === "string" ? parseFloat(amount) : amount;
  if (isNaN(numericAmount)) return "0,00 €";

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    // Italian leaves four-digit amounts without the thousands separator
    useGrouping: "always",
  }).format(numericAmount);
}

/**
 * Like {@link formatCurrency}, with the sign written out: `+` and `−`, or only
 * `−` when `signs` is "negative". Zero has no sign.
 */
export function formatSigned(
  amount: number | string,
  currency: string,
  signs: "both" | "negative" = "both"
): string {
  const value = Number(amount);
  const sign = value < 0 ? "−" : value > 0 && signs === "both" ? "+" : "";
  return sign + formatCurrency(Math.abs(value), currency);
}

/** Format a date as day, short month and year; empty string if invalid. */
export function formatDate(
  dateString: string | Date,
  locale: string = "it-IT"
): string {
  const date = typeof dateString === "string" ? new Date(dateString) : dateString;
  if (isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/** Like {@link formatDate}, with hours and minutes. */
export function formatDateTime(
  dateString: string | Date,
  locale: string = "it-IT"
): string {
  const date = typeof dateString === "string" ? new Date(dateString) : dateString;
  if (isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Date (YYYY-MM-DD) of `instant`, by default now, in the given IANA time zone. */
export function todayIn(timeZone: string = "UTC", instant: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Name of the month of a YYYY-MM-DD date, capitalized. */
export function monthName(day: string): string {
  const name = new Intl.DateTimeFormat("it-IT", { month: "long", timeZone: "UTC" });
  return capitalize(name.format(new Date(day)));
}

/**
 * Format a YYYY-MM-DD date as day and month. Given `today`, as a heading
 * instead: "Oggi", "Ieri" or with the day of the week, and the year if it is
 * another one.
 */
export function formatDay(day: string, today?: string): string {
  const date = new Date(day);
  const options = { day: "numeric", month: "long", timeZone: "UTC" } as const;
  if (!today) return new Intl.DateTimeFormat("it-IT", options).format(date);

  const daysAgo = (Date.parse(today) - date.getTime()) / 86_400_000;
  if (daysAgo === 0) return "Oggi";
  if (daysAgo === 1) return "Ieri";
  return capitalize(
    new Intl.DateTimeFormat("it-IT", {
      ...options,
      weekday: "long",
      year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    }).format(date)
  );
}
