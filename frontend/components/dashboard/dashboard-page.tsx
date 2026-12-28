"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Wallet } from "lucide-react";
import { api } from "../../lib/api-client";
import { describeTransaction } from "../../lib/transactions";
import { readablePair } from "../../lib/colors";
import { cn, todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type {
  AccountBalance,
  CategoryBreakdownResponse,
  DailyFlowResponse,
  DashboardSummary,
} from "../../types/analytics";
import type { Category } from "../../types/category";
import type { RecurringTransaction, Transaction } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { primaryButtonClass } from "../shared/form-controls";
import { Rosette } from "../shared/rosette";
import { MonthStrip } from "./month-strip";

const linkClass = "font-medium text-action underline hover:text-action-hover";

/**
 * Home of the dashboard: the month day by day with what is still expected,
 * account balances, recent transactions, expenses per category and the
 * recurring items to confirm.
 */
export default function DashboardPage() {
  const { user } = useAuth();
  const { t, formatCurrency, monthName } = useI18n();
  const baseCurrency = user?.base_currency || "EUR";

  const dailyQuery = useQuery<DailyFlowResponse>({
    queryKey: ["dashboard-daily"],
    queryFn: () => api.get<DailyFlowResponse>("/analytics/daily"),
  });
  const summaryQuery = useQuery<DashboardSummary>({
    queryKey: ["dashboard-summary"],
    queryFn: () => api.get<DashboardSummary>("/analytics/summary"),
  });
  const { data: recurringItems } = useQuery<RecurringTransaction[]>({
    queryKey: ["recurring"],
    queryFn: () => api.get<RecurringTransaction[]>("/recurring-transactions"),
  });

  const today = dailyQuery.data?.today ?? todayIn(user?.timezone);
  const dueRecurring = (recurringItems ?? []).filter(
    (item) => item.is_active && !item.auto_create && item.next_execution_date <= today
  ).length;
  const unconvertedCurrencies = [
    ...new Set([
      ...(summaryQuery.data?.unconverted_currencies ?? []),
      ...(dailyQuery.data?.unconverted_currencies ?? []),
    ]),
  ];

  return (
    <>
      {/* As wide as the page: it leaves the content column of the layout */}
      <section className="hero relative col-span-full! -mt-6 grid grid-cols-subgrid overflow-hidden bg-surface pb-5 pt-7 text-ink sm:-mt-8 lg:-mt-10 lg:pb-7 lg:pt-11">
        <Rosette
          lobes={12}
          lines={18}
          strokeWidth={0.16}
          className="pointer-events-none absolute -right-48 -top-48 h-100 w-100 text-[#c9d8ff] opacity-20 mask-b-from-60% mask-b-to-88% lg:-right-32 lg:-top-80 lg:h-175 lg:w-175"
        />
        <div className="relative col-start-2">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <h1 className="text-[clamp(2.25rem,10vw,3.5rem)] font-bold leading-none tracking-[-.03em] font-stretch-[125%] lg:text-[clamp(3.5rem,5vw,4.5rem)]">
              {monthName(today)}
            </h1>
            <Link
              href="/transactions?new=1"
              className={cn(primaryButtonClass, "hover:bg-action-hover")}
            >
              {t.common.newTransaction}
            </Link>
          </div>
          {dailyQuery.isError ? (
            <div role="alert" className="mt-8">
              <p>{t.dashboard.monthError}</p>
              <button
                type="button"
                onClick={() => dailyQuery.refetch()}
                className="min-h-11 font-semibold underline"
              >
                {t.common.retry}
              </button>
            </div>
          ) : (
            <>
              <MonthRecap flow={dailyQuery.data} />
              {dailyQuery.data ? (
                <MonthStrip flow={dailyQuery.data} />
              ) : (
                <div className="h-80" aria-busy="true" />
              )}
            </>
          )}
        </div>
      </section>

      <div className="space-y-12 pt-8 lg:pt-11">
        {(dueRecurring > 0 || unconvertedCurrencies.length > 0) && (
          <div className="space-y-3">
            {dueRecurring > 0 && (
              <p className="rounded-md bg-upcoming px-4 py-3">
                {t.dashboard.dueRecurring(dueRecurring)}{" "}
                <Link href="/recurring" className={linkClass}>
                  {t.dashboard.toRecurring}
                </Link>
              </p>
            )}
            {unconvertedCurrencies.length > 0 && (
              <p className="rounded-md bg-warning/10 px-4 py-3 text-warning">
                {t.dashboard.missingRates(unconvertedCurrencies.join(", "), baseCurrency)}{" "}
                <Link href="/settings" className="font-medium underline">
                  {t.dashboard.addRate}
                </Link>
              </p>
            )}
          </div>
        )}

        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 className="text-xl font-bold">{t.dashboard.accounts}</h2>
            {summaryQuery.data && (
              <p>
                {t.dashboard.netWorth}{" "}
                <b className="whitespace-nowrap text-2xl tabular-nums font-stretch-[115%]">
                  {formatCurrency(summaryQuery.data.net_worth, baseCurrency)}
                </b>
              </p>
            )}
          </div>
          {summaryQuery.isError ? (
            <ErrorState message={t.dashboard.accountsError} />
          ) : !summaryQuery.data ? (
            <LoadingState shape="notes" />
          ) : (
            <AccountNotes balances={summaryQuery.data.account_balances} baseCurrency={baseCurrency} />
          )}
        </section>

        <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <RecentTransactions today={today} baseCurrency={baseCurrency} timeZone={user?.timezone} />
          <TopCategories baseCurrency={baseCurrency} />
        </div>
      </div>
    </>
  );
}

/** Figures of the month; the marks before the names are those of the strip. */
function MonthRecap({ flow }: { flow: DailyFlowResponse | undefined }) {
  const { t, formatSigned } = useI18n();
  const show = (amount: number) => (flow ? formatSigned(amount, flow.base_currency) : "…");
  const upcoming = Number(flow?.upcoming_income) - Number(flow?.upcoming_expense);
  const figures = [
    {
      name: t.common.income,
      mark: "rounded-full bg-income",
      value: show(Number(flow?.total_income)),
    },
    { name: t.common.spent, mark: "rounded-xs bg-action", value: show(-Number(flow?.total_expense)) },
    {
      name: t.dashboard.upcoming,
      mark: "rounded-xs border-[1.5px] border-dashed border-(--upcoming-line) bg-upcoming",
      value: show(upcoming),
    },
  ];

  return (
    <dl className="mt-6 md:flex md:flex-wrap md:items-end md:gap-x-7 xl:gap-x-11 md:gap-y-4 lg:mt-8">
      {figures.map(({ name, mark, value }) => (
        <div key={name} className="flex items-center justify-between py-1.5 md:block md:py-0">
          <dt className="flex items-center gap-2 text-[15px] text-muted">
            <span className={cn("h-3 w-3", mark)} />
            {name}
          </dt>
          <dd className="whitespace-nowrap text-lg font-semibold tabular-nums md:mt-1 md:text-[23px] md:leading-tight">
            {value}
          </dd>
        </div>
      ))}
      <div className="mt-2 flex items-center justify-between border-t border-control pt-3.5 md:mt-0 md:block md:border-l md:border-t-0 md:pl-7 xl:pl-11 md:pt-0">
        <dt className="text-[15px] font-semibold">{t.dashboard.monthEnd}</dt>
        <dd className="whitespace-nowrap text-[28px] font-bold leading-none tracking-tight tabular-nums font-stretch-[115%] md:mt-1 md:text-[40px]">
          {flow ? formatSigned(flow.projected_net, flow.base_currency, "negative") : "…"}
        </dd>
      </div>
    </dl>
  );
}

/** The accounts as banknotes, in the colors chosen by the user. */
function AccountNotes({
  balances,
  baseCurrency,
}: {
  balances: AccountBalance[];
  baseCurrency: string;
}) {
  const { t, formatCurrency } = useI18n();
  const { data: accounts } = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
  const colors = new Map((accounts ?? []).map((account) => [account.id, account.color]));

  if (!balances.length) {
    return (
      <>
        <EmptyState
          icon={Wallet}
          title={t.dashboard.noAccountsTitle}
          description={t.dashboard.noAccountsDescription}
        />
        <Link href="/accounts" className={cn(primaryButtonClass, "hover:bg-action-hover")}>
          {t.dashboard.firstAccount}
        </Link>
      </>
    );
  }

  return (
    <ul className="mt-4 grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
      {balances.map((balance, i) => (
        <li key={balance.account_id}>
          <Link
            href={`/accounts/${balance.account_id}`}
            className="relative flex h-full min-h-26 flex-col justify-between gap-4 overflow-hidden rounded-lg px-5 py-4 transition-transform hover:-translate-y-0.5 motion-reduce:transition-none sm:min-h-36"
            style={readablePair(colors.get(balance.account_id))}
          >
            <Rosette
              lobes={[7, 9, 5, 8, 6][i % 5]}
              lines={11}
              strokeWidth={0.3}
              className="absolute -right-18 -top-14 h-65 w-65 opacity-20"
            />
            <span className="relative font-semibold wrap-anywhere">{balance.account_name}</span>
            <span className="relative">
              <b className="block text-[25px] leading-tight tracking-tight tabular-nums font-stretch-[112%]">
                {formatCurrency(balance.current_balance, balance.currency)}
              </b>
              {balance.currency !== baseCurrency && balance.current_balance_base != null && (
                <span className="text-sm tabular-nums">
                  {t.dashboard.about(formatCurrency(balance.current_balance_base, baseCurrency))}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Title of a dashboard section, with a link to the full page. */
function SectionHeader({ title, href, link }: { title: string; href: string; link: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="text-xl font-bold">{title}</h2>
      <Link href={href} className={cn(linkClass, "py-2 text-sm")}>
        {link}
      </Link>
    </div>
  );
}

/** The latest transactions, grouped by day in the user's time zone. */
function RecentTransactions({
  today,
  baseCurrency,
  timeZone,
}: {
  today: string;
  baseCurrency: string;
  timeZone: string | undefined;
}) {
  const { t, formatCurrency, formatDay, formatSigned } = useI18n();
  const transactionsQuery = useQuery<Transaction[]>({
    queryKey: ["recent-transactions"],
    queryFn: () => api.get<Transaction[]>("/transactions", { params: { limit: 6 } }),
  });
  const { data: accounts } = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });
  const accountsById = new Map((accounts ?? []).map((account) => [account.id, account]));
  const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));

  const groups = new Map<string, Transaction[]>();
  for (const transaction of transactionsQuery.data ?? []) {
    const day = todayIn(timeZone, new Date(transaction.date));
    groups.set(day, [...(groups.get(day) ?? []), transaction]);
  }

  return (
    <section>
      <SectionHeader
        title={t.dashboard.recent}
        href="/transactions"
        link={t.dashboard.allTransactions}
      />
      {transactionsQuery.isError ? (
        <ErrorState message={t.dashboard.recentError} />
      ) : !transactionsQuery.data ? (
        <LoadingState />
      ) : !groups.size ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={t.dashboard.noTransactionsTitle}
          description={t.dashboard.noTransactionsDescription}
        />
      ) : (
        [...groups].map(([day, transactions]) => (
          <div key={day}>
            <h3 className="pb-1 pt-3.5 text-sm text-muted">{formatDay(day, today)}</h3>
            <ul>
              {transactions.map((transaction) => {
                const { title, category, account } = describeTransaction(
                  transaction,
                  accountsById,
                  categoriesById,
                  t
                );
                const currency = accountsById.get(transaction.account_id)?.currency ?? baseCurrency;
                const amount = Number(transaction.amount);
                return (
                  <li key={transaction.id} className="flex justify-between gap-4 py-1.5">
                    <span className="min-w-0 wrap-anywhere">
                      {title}
                      <span className="block text-[13px] text-muted">
                        {transaction.type === "TRANSFER"
                          ? t.dashboard.transferFrom(account)
                          : category}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "whitespace-nowrap tabular-nums",
                        transaction.type === "INCOME" && "font-semibold text-income"
                      )}
                    >
                      {transaction.type === "TRANSFER"
                        ? formatCurrency(amount, currency)
                        : formatSigned(transaction.type === "INCOME" ? amount : -amount, currency)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/** The five categories with the highest expenses of the month. */
function TopCategories({ baseCurrency }: { baseCurrency: string }) {
  const { t, formatCurrency } = useI18n();
  const { data, isError } = useQuery<CategoryBreakdownResponse>({
    queryKey: ["dashboard-categories"],
    queryFn: () => api.get<CategoryBreakdownResponse>("/analytics/categories"),
  });

  return (
    <section>
      <SectionHeader title={t.dashboard.topCategories} href="/analytics" link={t.dashboard.details} />
      {isError ? (
        <ErrorState message={t.dashboard.categoriesError} />
      ) : !data ? (
        <LoadingState />
      ) : !data.breakdown.length ? (
        <p className="mt-3 text-muted">{t.dashboard.noExpenses}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {data.breakdown.slice(0, 5).map((category) => (
            <li key={category.category_id ?? "none"}>
              <div className="flex justify-between gap-4">
                <span className="min-w-0 wrap-anywhere">
                  {category.category_id ? category.category_name : t.common.uncategorized}
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  {formatCurrency(category.total, baseCurrency)}
                </span>
              </div>
              <div className="mt-1 h-2 rounded-xs bg-panel">
                <div
                  className="h-full origin-left animate-fill rounded-xs bg-action transition-[width] duration-500 ease-soft"
                  style={{ width: `${Math.min(category.percentage, 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
