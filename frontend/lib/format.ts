import type { Messages } from "./i18n/messages";

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Functions that write amounts and dates in the language of `t`. */
export function createFormatters(t: Messages) {
  /**
   * Format an amount as currency with two decimals; invalid amounts count as
   * zero. Without a known currency it is a plain number, never a guess.
   */
  const formatCurrency = (amount: number | string, currency: string | undefined): string =>
    new Intl.NumberFormat(t.intl, {
      ...(currency && { style: "currency", currency }),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      // Italian and Spanish leave four-digit amounts without the thousands separator
      useGrouping: "always",
    }).format(Number(amount) || 0);

  /**
   * Like `formatCurrency`, with the sign written out: `+` and `−`, or only `−`
   * when `signs` is "negative". Zero has no sign.
   */
  const formatSigned = (
    amount: number | string,
    currency: string | undefined,
    signs: "both" | "negative" = "both"
  ): string => {
    const value = Number(amount);
    const sign = value < 0 ? "−" : value > 0 && signs === "both" ? "+" : "";
    return sign + formatCurrency(Math.abs(value), currency);
  };

  /** Format a number with at most `decimals` decimals, or exactly `fixed`. */
  const formatNumber = (value: number | string, decimals: number, fixed?: number): string =>
    Number(value).toLocaleString(t.intl, {
      minimumFractionDigits: fixed,
      maximumFractionDigits: decimals,
    });

  /**
   * Format a YYYY-MM-DD day as day, short month and year; empty string if
   * invalid. For an instant, pass its day in the user's time zone (`todayIn`).
   */
  const formatDate = (day: string): string => {
    const date = new Date(day);
    if (isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(t.intl, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  };

  /** Name of the month of a YYYY-MM-DD date, capitalized; short, e.g. for a chart. */
  const monthName = (day: string, length: "long" | "short" = "long"): string => {
    const name = new Intl.DateTimeFormat(t.intl, { month: length, timeZone: "UTC" });
    const text = name.format(new Date(day));
    return length === "long" ? capitalize(text) : text;
  };

  /**
   * Format a YYYY-MM-DD date as day and month. Given `today`, as a heading
   * instead: "Today", "Yesterday" or with the day of the week, and the year if
   * it is another one.
   */
  const formatDay = (day: string, today?: string): string => {
    const date = new Date(day);
    const options = { day: "numeric", month: "long", timeZone: "UTC" } as const;
    if (!today) return new Intl.DateTimeFormat(t.intl, options).format(date);

    const daysAgo = (Date.parse(today) - date.getTime()) / 86_400_000;
    if (daysAgo === 0) return t.common.today;
    if (daysAgo === 1) return t.common.yesterday;
    return capitalize(
      new Intl.DateTimeFormat(t.intl, {
        ...options,
        weekday: "long",
        year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
      }).format(date)
    );
  };

  /**
   * Code and name of a currency, e.g. `USD - US Dollar`; just the code if the
   * name is unknown.
   */
  const currencyLabel = (code: string): string => {
    try {
      const name = new Intl.DisplayNames([t.intl], { type: "currency" }).of(code);
      return name ? `${code} - ${name}` : code;
    } catch {
      return code;
    }
  };

  return {
    formatCurrency,
    formatSigned,
    formatNumber,
    formatDate,
    monthName,
    formatDay,
    currencyLabel,
  };
}
