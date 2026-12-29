import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Join class names, resolving conflicting Tailwind classes (the last one wins). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Style that keeps an amount on one line: the size is `--amount-size`, or less
 * when the text would not fit in the nearest `@container`.
 */
export function fitAmount(text: string): { fontSize: string } {
  // A character of our font, at the widths used for amounts, takes at most 0.6em
  return { fontSize: `min(var(--amount-size), ${(100 / (text.length * 0.6)).toFixed(2)}cqi)` };
}

/** Date (YYYY-MM-DD) of `instant`, by default now, in the given IANA time zone. */
export function todayIn(timeZone: string = "UTC", instant: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}
