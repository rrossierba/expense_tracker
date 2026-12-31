"use client";

import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "../../lib/api-client";
import { shiftMonth } from "../../lib/months";
import { cn } from "../../lib/utils";
import type { MonthlyTrendResponse } from "../../types/analytics";
import { useI18n } from "../providers/i18n-provider";
import { SelectInput } from "../shared/form-controls";

/**
 * The last 12 months as bars, as high as their expenses; a click selects one.
 * `selected` is a YYYY-MM month, or null when the list is not about a month.
 */
export function MonthPicker({
  selected,
  onSelect,
}: {
  selected: string | null;
  onSelect: (month: string) => void;
}) {
  const { t, formatCurrency, monthName } = useI18n();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { data } = useQuery<MonthlyTrendResponse>({
    queryKey: ["analytics-trends"],
    queryFn: () => api.get<MonthlyTrendResponse>("/analytics/trends", { params: { months: 12 } }),
  });

  const isLoaded = !!data;
  // On narrow screens the months scroll: start from the latest
  useEffect(() => {
    scrollerRef.current?.scrollTo({ left: scrollerRef.current.scrollWidth });
  }, [isLoaded]);

  const months = (data?.data ?? []).map((item) => ({
    month: `${item.year}-${String(item.month).padStart(2, "0")}`,
    year: item.year,
    expense: Number(item.total_expense),
  }));
  const highest = Math.max(...months.map((item) => item.expense), 1);

  return (
    <div
      ref={scrollerRef}
      role="group"
      aria-label={t.transactions.months}
      className="-mx-5 grid min-h-25 auto-cols-[minmax(3.5rem,1fr)] grid-flow-col gap-1 overflow-x-auto px-5 py-1 sm:-mx-1 sm:px-1"
    >
      {months.map(({ month, year, expense }) => {
        const isSelected = month === selected;
        const spent = t.transactions.spentAmount(formatCurrency(expense, data?.base_currency));
        return (
          <button
            key={month}
            type="button"
            aria-pressed={isSelected}
            aria-label={`${monthName(`${month}-01`)} ${year}, ${spent}`}
            title={spent}
            onClick={() => onSelect(month)}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-md px-0.5 pb-1.5 pt-2 text-sm hover:bg-panel",
              isSelected ? "bg-panel font-bold" : "text-muted"
            )}
          >
            <span className="flex h-14 w-full items-end justify-center">
              <span
                className={cn(
                  "min-h-0.5 w-1/2 max-w-7.5 rounded-t-[3px] bg-action",
                  !isSelected && "opacity-60"
                )}
                style={{ height: `${(expense / highest) * 100}%` }}
              />
            </span>
            {monthName(`${month}-01`, "short")}
          </button>
        );
      })}
    </div>
  );
}

/** Years accepted by the API for the date of a transaction. */
const FIRST_YEAR = 2000;
const LAST_YEAR = 2100;

/**
 * Previous month, next month and year, to reach any month of {@link MonthPicker}
 * and those before it. `month` and `today` are YYYY-MM months.
 */
export function MonthNavigation({
  month,
  today,
  onSelect,
}: {
  month: string;
  today: string;
  onSelect: (month: string) => void;
}) {
  const { t } = useI18n();
  const year = Number(month.slice(0, 4));
  // Up to next year, where a planned transaction may be, or to the one shown
  const lastYear = Math.max(Number(today.slice(0, 4)) + 1, year);
  const years = Array.from({ length: lastYear - FIRST_YEAR + 1 }, (_, index) => lastYear - index);
  const arrowClass =
    "flex h-11 w-11 items-center justify-center rounded-md text-muted enabled:hover:bg-panel enabled:hover:text-ink disabled:opacity-40";

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={t.transactions.previousMonth}
        title={t.transactions.previousMonth}
        disabled={month === `${FIRST_YEAR}-01`}
        onClick={() => onSelect(shiftMonth(month, -1))}
        className={arrowClass}
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <button
        type="button"
        aria-label={t.transactions.nextMonth}
        title={t.transactions.nextMonth}
        disabled={month === `${LAST_YEAR}-12`}
        onClick={() => onSelect(shiftMonth(month, 1))}
        className={arrowClass}
      >
        <ChevronRight className="h-5 w-5" />
      </button>
      <SelectInput
        aria-label={t.transactions.year}
        value={year}
        onChange={(event) => onSelect(`${event.target.value}-${month.slice(5)}`)}
        className="mt-0! w-24!"
      >
        {years.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </SelectInput>
    </div>
  );
}
