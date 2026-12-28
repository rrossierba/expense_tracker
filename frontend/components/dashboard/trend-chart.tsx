"use client";

import { useState, type KeyboardEvent } from "react";
import type { MonthlyTrendResponse } from "../../types/analytics";
import { cn } from "../../lib/utils";
import { useI18n } from "../providers/i18n-provider";
import { keyTarget } from "./month-strip";

/** One of the two bars of a month; `value` out of `highest`. */
function Bar({
  value,
  highest,
  delay,
  className,
}: {
  value: number;
  highest: number;
  delay: number;
  className: string;
}) {
  return (
    <span
      className={cn(
        "w-[36%] max-w-6 origin-bottom animate-grow rounded-t-[3px] transition-[height] duration-500 ease-soft",
        value > 0 && "min-h-0.5",
        className
      )}
      style={{ height: `${(value / highest) * 100}%`, animationDelay: `${delay}ms` }}
    />
  );
}

/**
 * Income and expenses of the last months side by side. The month under the
 * pointer, tapped or reached with the arrow keys is described below the chart;
 * a table has the same data.
 */
export function TrendChart({ trend }: { trend: MonthlyTrendResponse }) {
  const { t, formatCurrency, formatSigned, monthName } = useI18n();
  const [picked, setPicked] = useState<number | null>(null);
  const currency = trend.base_currency;
  const months = trend.data.map((item) => {
    const firstDay = `${item.year}-${String(item.month).padStart(2, "0")}-01`;
    const income = Number(item.total_income);
    const expense = Number(item.total_expense);
    return {
      key: firstDay,
      label: monthName(firstDay, "short"),
      name: `${monthName(firstDay)} ${item.year}`,
      income,
      expense,
      incomeText: formatCurrency(income, currency),
      expenseText: formatCurrency(expense, currency),
      savedText: formatSigned(income - expense, currency, "negative"),
    };
  });
  const highest = Math.max(1, ...months.flatMap((month) => [month.income, month.expense]));
  const selected = Math.min(picked ?? months.length - 1, months.length - 1);
  const describe = (month: (typeof months)[number]) =>
    t.analytics.monthSummary(month.name, month.incomeText, month.expenseText, month.savedText);

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = keyTarget(event.key, selected, months.length);
    if (target === undefined) return;
    event.preventDefault();
    const button = event.currentTarget.children.item(target);
    if (button instanceof HTMLElement) button.focus();
  };

  return (
    <div>
      <div className="mt-3 flex gap-5 text-[15px] text-muted">
        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-xs bg-income" /> {t.common.income}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-xs bg-action" /> {t.analytics.expenses}
        </span>
      </div>
      <div
        role="group"
        aria-label={t.analytics.months}
        className="mt-5 grid auto-cols-fr grid-flow-col"
        onKeyDown={handleKey}
      >
        {months.map((month, i) => (
          <button
            key={month.key}
            type="button"
            tabIndex={i === selected ? 0 : -1}
            aria-pressed={i === selected}
            aria-label={describe(month)}
            onPointerEnter={() => setPicked(i)}
            onFocus={() => setPicked(i)}
            onClick={() => setPicked(i)}
            className="group min-w-0 focus-visible:z-10"
          >
            <span className="flex h-56 items-end justify-center gap-0.5 border-b border-control to-transparent to-60% group-aria-pressed:bg-linear-to-t group-aria-pressed:from-panel sm:h-72">
              <Bar value={month.income} highest={highest} delay={i * 25} className="bg-income" />
              <Bar value={month.expense} highest={highest} delay={i * 25} className="bg-action" />
            </span>
            <span
              className={cn(
                "mt-2 block text-[13px] text-muted group-aria-pressed:font-bold group-aria-pressed:text-ink",
                // Small screens have room for every other label
                (months.length - 1 - i) % 2 === 1 && "max-sm:invisible"
              )}
            >
              {month.label}
            </span>
          </button>
        ))}
      </div>

      {/* Screen readers get the same text from the button */}
      <p aria-hidden="true" className="mt-3 min-h-12 font-semibold tabular-nums sm:min-h-6">
        {months.slice(selected, selected + 1).map(describe)}
      </p>

      <details className="mt-1 max-w-2xl text-[15px]">
        <summary className="w-max cursor-pointer py-2.5 font-medium">{t.strip.showTable}</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-right tabular-nums">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-4 text-left font-normal">{t.analytics.month}</th>
                <th className="py-1 pr-4 font-normal">{t.common.income}</th>
                <th className="py-1 pr-4 font-normal">{t.analytics.expenses}</th>
                <th className="py-1 font-normal">{t.analytics.saved}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((month) => (
                <tr key={month.key} className="whitespace-nowrap border-t border-line">
                  <td className="py-1.5 pr-4 text-left">{month.name}</td>
                  <td className="py-1.5 pr-4">{month.incomeText}</td>
                  <td className="py-1.5 pr-4">{month.expenseText}</td>
                  <td className="py-1.5">{month.savedText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
