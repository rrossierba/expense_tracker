"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DailyFlowResponse, UpcomingOccurrence } from "../../types/analytics";
import type { Messages } from "../../lib/i18n/messages";
import { cn } from "../../lib/utils";
import { useI18n, type I18n } from "../providers/i18n-provider";

/** What a day of the strip shows: recorded amounts and expected occurrences. */
interface StripDay {
  date: string;
  income: number;
  expense: number;
  upcoming: UpcomingOccurrence[];
  upcomingExpense: number;
  hasUpcomingIncome: boolean;
  /** Height of the bar, as a percentage of the highest one. */
  height: number;
}

/** Amount of an occurrence, negative for an expense. */
function signedAmount(item: UpcomingOccurrence): number {
  return item.type === "INCOME" ? Number(item.amount) : -Number(item.amount);
}

/** Name of an occurrence, with a generic one when the user gave none. */
function occurrenceName(item: UpcomingOccurrence, t: Messages): string {
  return item.payee || item.description || t.transactionTypes[item.type];
}

/** Joins the days of the response with the occurrences expected on each. */
function toStripDays(flow: DailyFlowResponse): StripDay[] {
  const days = flow.days.map((day) => {
    const upcoming = flow.upcoming.filter((item) => item.expected_date === day.date);
    return {
      date: day.date,
      income: Number(day.income),
      expense: Number(day.expense),
      upcoming,
      upcomingExpense: upcoming
        .filter((item) => item.type === "EXPENSE")
        .reduce((total, item) => total + Number(item.amount), 0),
      hasUpcomingIncome: upcoming.some((item) => item.type === "INCOME"),
    };
  });
  const highest = Math.max(...days.map((day) => day.expense + day.upcomingExpense), 1);
  return days.map((day) => ({
    ...day,
    height: ((day.expense + day.upcomingExpense) / highest) * 100,
  }));
}

/** One sentence with everything that happens on a day. */
function describeDay(
  day: StripDay,
  today: string,
  currency: string,
  { t, formatCurrency, formatDay, formatSigned }: I18n
): string {
  const parts: string[] = [];
  if (day.expense) parts.push(t.strip.spent(formatCurrency(day.expense, currency)));
  if (day.income) parts.push(t.strip.received(formatCurrency(day.income, currency)));
  for (const item of day.upcoming) {
    const when =
      item.due_date < item.expected_date
        ? t.strip.waitingSince(formatDay(item.due_date))
        : t.strip.upcoming;
    parts.push(`${occurrenceName(item, t)} ${formatSigned(signedAmount(item), currency)} ${when}`);
  }
  if (!parts.length) parts.push(day.date > today ? t.strip.nothingPlanned : t.strip.noExpenses);
  return `${formatDay(day.date)}: ${parts.join(", ")}`;
}

/** Columns the label of the largest expected expense takes beside its bar. */
const LABEL_COLUMNS = 5;

/**
 * The largest expected expense and the side of its bar where the label fits
 * without covering other bars; null if there is none or no room.
 */
function placeLabel(days: StripDay[]) {
  const largest = days
    .flatMap((day, index) =>
      day.upcoming
        .filter((item) => item.type === "EXPENSE")
        .map((item) => ({ item, index, top: Math.max(day.height, 25) }))
    )
    .reduce<{ item: UpcomingOccurrence; index: number; top: number } | null>(
      (best, next) => (best && Number(best.item.amount) >= Number(next.item.amount) ? best : next),
      null
    );
  if (!largest) return null;
  const isFree = (from: number) =>
    from >= 0 &&
    from + LABEL_COLUMNS <= days.length &&
    days.slice(from, from + LABEL_COLUMNS).every((day) => day.height < largest.top - 25);
  if (isFree(largest.index - LABEL_COLUMNS)) return { ...largest, side: "left" as const };
  if (isFree(largest.index + 1)) return { ...largest, side: "right" as const };
  return null;
}

/** Index of the day a key moves to from `current`; undefined for the other keys. */
export function keyTarget(key: string, current: number, count: number): number | undefined {
  if (key === "ArrowLeft") return Math.max(current - 1, 0);
  if (key === "ArrowRight") return Math.min(current + 1, count - 1);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
}

/**
 * The month as a strip of days: a bar for the expenses, dashed when expected,
 * and a dot for the income, hollow when expected. The day under the pointer,
 * tapped or reached with the arrow keys is described below the strip.
 */
export function MonthStrip({ flow }: { flow: DailyFlowResponse }) {
  const i18n = useI18n();
  const { t, formatCurrency } = i18n;
  const [selectedDate, setSelectedDate] = useState(flow.today);
  const currency = flow.base_currency;
  const days = toStripDays(flow);
  const todayIndex = days.findIndex((day) => day.date === flow.today);
  const found = days.findIndex((day) => day.date === selectedDate);
  // The month may change while the page is open
  const selected = found >= 0 ? found : Math.max(todayIndex, 0);

  const label = placeLabel(days);
  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

  const handlePointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * days.length);
    const day = days.at(Math.min(Math.max(index, 0), days.length - 1));
    if (day) setSelectedDate(day.date);
  };

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = keyTarget(event.key, selected, days.length);
    if (target === undefined) return;
    event.preventDefault();
    const button = event.currentTarget.children.item(target);
    if (button instanceof HTMLElement) button.focus();
  };

  return (
    <section aria-label={t.strip.label} className="mt-7">
      <div className="relative">
        <div
          role="group"
          aria-label={t.strip.days}
          className="grid h-44 touch-pan-y sm:h-52"
          style={columns}
          onPointerMove={handlePointer}
          onKeyDown={handleKey}
        >
          {days.map((day, i) => (
            <button
              key={day.date}
              type="button"
              tabIndex={i === selected ? 0 : -1}
              aria-pressed={i === selected}
              aria-label={describeDay(day, flow.today, currency, i18n)}
              onFocus={() => setSelectedDate(day.date)}
              onClick={() => setSelectedDate(day.date)}
              className={cn(
                "relative flex h-full items-end justify-center border-b border-control to-transparent to-60% focus-visible:z-10 aria-pressed:bg-linear-to-t aria-pressed:from-panel",
                i === todayIndex && "border-b-4 border-action"
              )}
            >
              <span
                className="flex w-[72%] max-w-5 origin-bottom animate-grow flex-col transition-[height] duration-500 ease-soft sm:w-[62%]"
                style={{ height: `${day.height}%`, animationDelay: `${i * 14}ms` }}
              >
                {day.upcomingExpense > 0 && (
                  <span
                    className={cn(
                      "min-h-1 rounded-t-[3px] border-[1.5px] border-dashed border-(--upcoming-line) bg-upcoming",
                      !day.expense && "border-b-0"
                    )}
                    style={{ flex: `${day.upcomingExpense} 1 0` }}
                  />
                )}
                {day.expense > 0 && (
                  <span
                    className={cn("min-h-0.5 bg-action", !day.upcomingExpense && "rounded-t-[3px]")}
                    style={{ flex: `${day.expense} 1 0` }}
                  />
                )}
              </span>
              {(day.income > 0 || day.hasUpcomingIncome) && (
                <span
                  className={cn(
                    "absolute -bottom-1.5 h-2 w-2 rounded-full ring-2 ring-surface sm:h-2.5 sm:w-2.5",
                    day.income > 0 ? "bg-income" : "border-2 border-income bg-surface"
                  )}
                />
              )}
            </button>
          ))}
        </div>
        {label && (
          <p
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute hidden max-w-28 text-[13px] leading-tight lg:block",
              label.side === "left" && "text-right"
            )}
            style={{
              top: `${100 - label.top}%`,
              ...(label.side === "left"
                ? { right: `calc(${((days.length - label.index) / days.length) * 100}% + 4px)` }
                : { left: `calc(${((label.index + 1) / days.length) * 100}% + 4px)` }),
            }}
          >
            <span className="block truncate">{occurrenceName(label.item, t)}</span>
            <b className="whitespace-nowrap tabular-nums">
              {formatCurrency(label.item.amount, currency)}
            </b>
          </p>
        )}
      </div>

      <div aria-hidden="true" className="mt-2 grid text-[13px] text-muted" style={columns}>
        {days.map((day, i) => {
          const isToday = i === todayIndex;
          // Small screens have room for one label a week
          const isKey = isToday || (i % 7 === 0 && Math.abs(i - todayIndex) > 2);
          return (
            <span
              key={day.date}
              className={cn(
                "flex justify-center",
                isToday && "font-bold text-ink",
                !isKey && "max-xl:invisible"
              )}
            >
              {isToday ? t.strip.today : i + 1}
            </span>
          );
        })}
      </div>

      {/* Screen readers get the same text from the button */}
      <p aria-hidden="true" className="mt-3 min-h-12 font-semibold sm:min-h-6">
        {days.slice(selected, selected + 1).map((day) => describeDay(day, flow.today, currency, i18n))}
      </p>

      <div className="mt-1 flex flex-wrap items-start justify-between gap-x-8">
        <details className="max-w-lg flex-1 text-[15px]">
          <summary className="w-max cursor-pointer py-2.5 font-medium">{t.strip.showTable}</summary>
          <MonthTable days={days} currency={currency} />
        </details>
        {days.some((day) => day.hasUpcomingIncome) && (
          <p className="flex items-center gap-2 py-2.5 text-[13px] text-muted">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-income" />
            {t.strip.upcomingIncome}
          </p>
        )}
      </div>
    </section>
  );
}

/** The same data as the strip, one row per amount. */
function MonthTable({ days, currency }: { days: StripDay[]; currency: string }) {
  const { t, formatDay, formatSigned } = useI18n();
  const rows = days.flatMap((day) => [
    ...(day.expense ? [{ day, name: t.strip.expenses, amount: -day.expense }] : []),
    ...(day.income ? [{ day, name: t.common.income, amount: day.income }] : []),
    ...day.upcoming.map((item) => ({
      day,
      name: `${occurrenceName(item, t)} (${t.strip.upcoming})`,
      amount: signedAmount(item),
    })),
  ]);
  if (!rows.length) return <p className="pb-2 text-muted">{t.strip.empty}</p>;

  return (
    <table className="w-full text-left">
      <thead className="text-muted">
        <tr>
          <th className="py-1 pr-4 font-normal">{t.strip.day}</th>
          <th className="py-1 pr-4 font-normal">{t.strip.transaction}</th>
          <th className="py-1 text-right font-normal">{t.common.amount}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-t border-line">
            <td className="whitespace-nowrap py-1.5 pr-4">{formatDay(row.day.date)}</td>
            <td className="py-1.5 pr-4 wrap-anywhere">{row.name}</td>
            <td className="whitespace-nowrap py-1.5 text-right tabular-nums">
              {formatSigned(row.amount, currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
