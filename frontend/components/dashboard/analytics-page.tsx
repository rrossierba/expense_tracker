"use client";

import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { api } from "../../lib/api-client";
import { monthBounds, monthIn, shiftMonth, validMonth } from "../../lib/months";
import { categoryExpensesPath } from "../../lib/transactions-view";
import { cn } from "../../lib/utils";
import type {
  CategoryBreakdownResponse,
  DashboardSummary,
  MonthlyTrendResponse,
} from "../../types/analytics";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { PageHeader } from "../shared/page-header";
import { useAddressView } from "../shared/use-address-view";
import { MonthNavigation } from "./month-picker";
import { TrendChart } from "./trend-chart";

const readMonth = (params: URLSearchParams) => validMonth(params.get("month"));
const pathOfMonth = (month: string | null) =>
  month ? `/analytics?month=${month}` : "/analytics";

/**
 * Analytics of a month, by default the current one: totals next to those of the
 * month before, savings rate and expenses per category. In between, income and
 * expenses of the last 12 months. The month stays in the address.
 */
export default function AnalyticsPage() {
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, formatNumber, monthName } = useI18n();
  const currency = user?.base_currency ?? "EUR";
  const timeZone = user?.timezone;
  const today = monthIn(timeZone);
  const [pickedMonth, showMonth] = useAddressView(readMonth, pathOfMonth);
  const month = pickedMonth ?? today;
  const previousMonth = shiftMonth(month, -1);

  const summaryOf = (of: string) => ({
    queryKey: ["dashboard-summary", { month: of, timeZone }],
    queryFn: () =>
      api.get<DashboardSummary>("/analytics/summary", { params: monthBounds(of, timeZone) }),
    placeholderData: keepPreviousData,
  });
  const summaryQuery = useQuery(summaryOf(month));
  const previousQuery = useQuery({
    ...summaryOf(previousMonth),
    enabled: previousMonth >= "2000-01", // the API accepts no dates before
  });
  const categoriesQuery = useQuery<CategoryBreakdownResponse>({
    queryKey: ["dashboard-categories", { month, timeZone }],
    queryFn: () =>
      api.get<CategoryBreakdownResponse>("/analytics/categories", {
        params: monthBounds(month, timeZone),
      }),
    placeholderData: keepPreviousData,
  });
  const trendsQuery = useQuery<MonthlyTrendResponse>({
    queryKey: ["analytics-trends"],
    queryFn: () => api.get<MonthlyTrendResponse>("/analytics/trends", { params: { months: 12 } }),
  });

  const summary = summaryQuery.data;
  const savingsRate = Number(summary?.total_income)
    ? (Number(summary?.net_balance) / Number(summary?.total_income)) * 100
    : 0;
  // Not while it still has the figures of another month
  const previous = previousQuery.isPlaceholderData ? undefined : previousQuery.data;
  const beforeThat = (amount: string | undefined) =>
    amount !== undefined && `${monthName(`${previousMonth}-01`)}: ${formatCurrency(amount, currency)}`;
  const figures = [
    {
      name: t.analytics.monthIncome,
      value: formatCurrency(summary?.total_income ?? 0, currency),
      before: beforeThat(previous?.total_income),
    },
    {
      name: t.analytics.monthExpenses,
      value: formatCurrency(summary?.total_expense ?? 0, currency),
      before: beforeThat(previous?.total_expense),
    },
    { name: t.analytics.savingsRate, value: `${formatNumber(savingsRate, 1, 1)}%` },
  ];

  return (
    <div>
      <PageHeader title={t.analytics.title} description={t.analytics.description} />

      <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 aria-live="polite" className="text-2xl font-bold tracking-tight">
          {monthName(`${month}-01`)} {month.slice(0, 4)}
        </h2>
        <MonthNavigation
          month={month}
          today={today}
          onSelect={(value) => showMonth(value === today ? null : value)}
        />
      </div>

      {summaryQuery.isError ? (
        <div className="mt-4">
          <ErrorState message={errorMessage(summaryQuery.error)} />
        </div>
      ) : (
        <dl
          className={cn(
            "mt-4 sm:flex sm:flex-wrap sm:gap-x-11 sm:gap-y-4",
            summaryQuery.isPlaceholderData && "opacity-60"
          )}
        >
          {figures.map(({ name, value, before }) => (
            <div key={name} className="flex items-baseline justify-between py-1.5 sm:block sm:py-0">
              <dt className="text-[15px] text-muted">{name}</dt>
              <dd className="text-right sm:text-left whitespace-nowrap text-lg font-bold tabular-nums sm:mt-1 sm:text-[28px] sm:leading-tight sm:tracking-tight sm:font-stretch-[112%]">
                {summary ? value : "…"}
                {before && (
                  <span className="block text-sm font-normal tracking-normal text-muted font-stretch-normal">
                    {before}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <section className="mt-11">
        <h2 className="text-2xl font-bold tracking-tight">{t.analytics.trend}</h2>
        {trendsQuery.isPending ? (
          <LoadingState label={t.analytics.loading} shape="chart" />
        ) : trendsQuery.isError ? (
          <ErrorState message={errorMessage(trendsQuery.error)} />
        ) : !trendsQuery.data.data.length ? (
          <EmptyState
            icon={BarChart3}
            title={t.analytics.noDataTitle}
            description={t.analytics.noDataDescription}
          />
        ) : (
          <TrendChart trend={trendsQuery.data} />
        )}
      </section>

      <section className="mt-11">
        <h2 className="text-2xl font-bold tracking-tight">{t.analytics.byCategory}</h2>
        <p className="mt-1 text-[15px] text-muted">{t.analytics.byCategoryHint}</p>
        {categoriesQuery.isPending ? (
          <LoadingState label={t.analytics.loading} />
        ) : categoriesQuery.isError ? (
          <ErrorState message={errorMessage(categoriesQuery.error)} />
        ) : !categoriesQuery.data.breakdown.length ? (
          <EmptyState
            icon={BarChart3}
            title={t.analytics.noExpensesTitle}
            description={t.analytics.noExpensesDescription}
          />
        ) : (
          <ul
            className={cn(
              "mt-4 border-t border-line",
              categoriesQuery.isPlaceholderData && "opacity-60"
            )}
          >
            {categoriesQuery.data.breakdown.map((item) => (
              <li
                key={item.category_id ?? "none"}
                className="border-b border-line"
              >
                <Link
                  href={categoryExpensesPath(item.category_id, pickedMonth)}
                  className="grid grid-cols-[minmax(0,1fr)_auto_3rem] items-center gap-x-4 gap-y-2 rounded-md py-3 hover:bg-panel md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_8rem_3rem] md:gap-x-7"
                >
                  <span className="font-semibold wrap-anywhere">
                    {/* The backend names the expenses without a category in English */}
                    {item.category_id ? item.category_name : t.common.uncategorized}
                  </span>
                  <span className="whitespace-nowrap text-right font-semibold tabular-nums md:col-start-3">
                    {formatCurrency(item.total, currency)}
                  </span>
                  <span className="text-right tabular-nums text-muted md:col-start-4">
                    {formatNumber(item.percentage, 0)}%
                  </span>
                  <span className="col-span-full block h-3.5 overflow-hidden rounded-[3px] bg-line md:col-span-1 md:col-start-2 md:row-start-1">
                    <span
                      className="block h-full origin-left animate-fill rounded-r-[3px] bg-action transition-[width] duration-500 ease-soft"
                      style={{ width: `${Math.min(item.percentage, 100)}%` }}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
