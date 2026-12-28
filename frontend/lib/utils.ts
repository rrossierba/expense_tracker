import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Join class names, resolving conflicting Tailwind classes (the last one wins). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Date (YYYY-MM-DD) of `instant`, by default now, in the given IANA time zone. */
export function todayIn(timeZone: string = "UTC", instant: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}
