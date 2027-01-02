"use client";

import { useEffect, useMemo, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowLeftRight, Plus } from "lucide-react";
import {
  allAccountsQuery,
  latestTransactionQuery,
  selectableAccounts,
  startingAccountId,
} from "../../lib/accounts";
import { api } from "../../lib/api-client";
import { allCategoriesQuery } from "../../lib/categories";
import { DEFAULT_COLOR } from "../../lib/colors";
import { monthBounds, monthIn } from "../../lib/months";
import { MOVEMENT_KEYS, describeTransaction, groupByDay } from "../../lib/transactions";
import {
  NO_CATEGORY,
  NO_FILTERS,
  readTransactionsView,
  transactionsPath,
} from "../../lib/transactions-view";
import { cn, todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category, Tag } from "../../types/category";
import type { Transaction, TransactionTotals, TransactionType } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import { EmptyState, ErrorState, LoadingState, RetryError } from "../shared/async-state";
import { SelectInput, TextInput, primaryButtonClass, secondaryButtonClass } from "../shared/form-controls";
import { PageHeader } from "../shared/page-header";
import { useAddressView } from "../shared/use-address-view";
import { useConfirm } from "../shared/use-confirm";
import { MonthNavigation, MonthPicker } from "./month-picker";
import { TagNames } from "./tag-names";
import { TransactionDialog } from "./transaction-dialog";

const PAGE_SIZE = 50;

/** How long to wait after the last key before searching, in milliseconds. */
const SEARCH_DELAY = 300;

/**
 * The transactions of a month grouped by day, or those of every month that
 * match a search, with filters and the form to record and edit them. The month,
 * the search and the filters stay in the address.
 *
 * With `startNew` the page opens with the form for a new transaction.
 */
export default function TransactionsPage({ startNew = false }: { startNew?: boolean }) {
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, formatDate, formatDay, formatSigned, monthName } =
    useI18n();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { confirm, confirmDialog } = useConfirm();
  const [view, show] = useAddressView(readTransactionsView, transactionsPath);
  const { filters } = view;
  const setFilters = (changed: typeof NO_FILTERS) => show({ ...view, filters: changed });
  const [searchText, setSearchText] = useState(view.search);
  const [shownSearch, setShownSearch] = useState(view.search);
  const [showFilters, setShowFilters] = useState(false);
  // Transaction in the form: null for a new one, undefined while it is closed
  const [editing, setEditing] = useState<Transaction | null | undefined>(
    startNew ? null : undefined
  );

  // Reloading the page must not open the form again
  useEffect(() => {
    if (startNew) window.history.replaceState(null, "", "/transactions");
  }, [startNew]);

  const timeZone = user?.timezone;
  const today = todayIn(timeZone);
  const month = view.month ?? monthIn(timeZone);
  const typedSearch = searchText.trim();
  // Not typed here: a link to this page, or a button that clears it
  if (view.search !== shownSearch) {
    setShownSearch(view.search);
    if (view.search !== typedSearch) setSearchText(view.search);
  }
  useEffect(() => {
    if (typedSearch === view.search) return;
    const timer = setTimeout(() => show({ ...view, search: typedSearch }), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [typedSearch, view, show]);
  // Emptying the field goes back to the month at once
  const search = typedSearch && view.search;
  const isFiltered = Object.values(filters).some(Boolean);

  // The same for the list and for its totals
  const scope = search ? { search } : { month, timeZone };
  const filterParams = {
    ...(search ? { search } : monthBounds(month, timeZone)),
    tx_type: filters.type,
    account_id: filters.accountId,
    category_id: filters.categoryId === NO_CATEGORY ? "" : filters.categoryId,
    uncategorized: filters.categoryId === NO_CATEGORY || undefined,
    tag_id: filters.tagId,
  };
  const transactionsQuery = useInfiniteQuery({
    queryKey: ["transactions", scope, filters],
    queryFn: ({ pageParam }) =>
      api.get<Transaction[]>("/transactions", {
        params: { ...filterParams, limit: PAGE_SIZE, offset: pageParam },
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === PAGE_SIZE ? pages.length * PAGE_SIZE : undefined,
    placeholderData: keepPreviousData,
  });
  const totalsQuery = useQuery<TransactionTotals>({
    queryKey: ["transactions", "totals", scope, filters],
    queryFn: () => api.get<TransactionTotals>("/transactions/totals", { params: filterParams }),
    placeholderData: keepPreviousData,
  });
  const accountsQuery = useQuery(allAccountsQuery);
  const latestQuery = useQuery(latestTransactionQuery);
  const categoriesQuery = useQuery(allCategoriesQuery);
  const tagsQuery = useQuery<Tag[]>({
    queryKey: ["tags"],
    queryFn: () => api.get<Tag[]>("/tags"),
  });

  const deleteTransaction = useMutation({
    mutationFn: (id: string) => api.delete(`/transactions/${id}`),
    onSuccess: async () => {
      setEditing(undefined);
      await Promise.all(
        MOVEMENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      );
      notify(t.notices.transactionDeleted);
    },
  });

  const accountsById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((account) => [account.id, account])),
    [accountsQuery.data]
  );
  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category])),
    [categoriesQuery.data]
  );
  const transactions = useMemo(
    () => transactionsQuery.data?.pages.flat() ?? [],
    [transactionsQuery.data]
  );
  const days = useMemo(() => groupByDay(transactions, timeZone), [transactions, timeZone]);

  const currencyOf = (transaction: Transaction) =>
    accountsById.get(transaction.account_id)?.currency;

  /** What was spent in a day, or null if nothing or in different or unknown currencies. */
  const spentIn = (group: Transaction[]): string | null => {
    const expenses = group.filter((transaction) => transaction.type === "EXPENSE");
    const currencies = new Set(expenses.map(currencyOf));
    if (currencies.size !== 1 || currencies.has(undefined)) return null;
    const total = expenses.reduce((sum, transaction) => sum + Number(transaction.amount), 0);
    return formatSigned(-total, [...currencies][0]);
  };

  const totals = totalsQuery.data;
  const totalsCurrency = totals?.base_currency ?? "EUR";
  const missingRates = totals?.unconverted_currencies ?? [];
  const upcoming = Number(totals?.upcoming_income) - Number(totals?.upcoming_expense);
  const hasUpcoming = !!Number(totals?.upcoming_income) || !!Number(totals?.upcoming_expense);

  /** Show a month, with no search; the filters stay unless others are given. */
  const selectMonth = (value: string, withFilters = filters) => {
    setSearchText("");
    show({
      month: value === monthIn(timeZone) ? null : value,
      search: "",
      filters: withFilters,
    });
  };

  const clearFilters = () => {
    setSearchText("");
    show({ ...view, search: "", filters: NO_FILTERS });
  };

  const askDelete = (transaction: Transaction) => {
    const { title } = describeTransaction(transaction, accountsById, categoriesById, t);
    confirm({
      title: t.transactions.deleteTitle,
      message: t.transactions.deleteMessage(
        title,
        formatDate(todayIn(timeZone, new Date(transaction.date))),
        formatCurrency(transaction.amount, currencyOf(transaction))
      ),
      confirmLabel: t.transactions.deleteConfirm,
      danger: true,
      onConfirm: () => deleteTransaction.mutateAsync(transaction.id),
    });
  };

  const { hasNextPage } = transactionsQuery;
  const count = transactions.length;
  const accounts = accountsQuery.data ?? [];
  const archivedAccounts = accounts.filter((account) => account.is_archived);
  const categories = categoriesQuery.data ?? [];
  const archivedCategories = categories.filter((category) => category.is_archived);
  const tags = tagsQuery.data ?? [];
  // The form starts from the last used account, so it waits for it and for the list
  const canOpenForm = !!accountsQuery.data && !latestQuery.isPending;
  const activeFilters = Object.values(filters).filter(Boolean).length;

  return (
    <div>
      <PageHeader
        title={t.transactions.title}
        action={
          <button
            type="button"
            className={primaryButtonClass}
            disabled={!canOpenForm}
            onClick={() => setEditing(null)}
          >
            <Plus className="h-4 w-4" /> {t.common.newTransaction}
          </button>
        }
      />

      <div className="mt-7">
        <MonthPicker selected={search ? null : month} onSelect={selectMonth} />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-9 gap-y-2">
        <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 sm:mr-auto sm:w-auto">
          <h2 aria-live="polite" className="text-2xl font-bold tracking-tight">
            {search ? t.transactions.allMonths : `${monthName(`${month}-01`)} ${month.slice(0, 4)}`}
          </h2>
          {!search && (
            <MonthNavigation month={month} today={monthIn(timeZone)} onSelect={selectMonth} />
          )}
        </div>
        {totals && (
          <div
            className={cn(
              "flex flex-wrap gap-x-9 gap-y-1",
              totalsQuery.isPlaceholderData && "opacity-60"
            )}
          >
            <p className="text-muted">
              {t.common.income}{" "}
              <span className="ml-1 text-lg font-bold tabular-nums text-income">
                {formatSigned(totals.total_income, totalsCurrency)}
              </span>
            </p>
            <p className="text-muted">
              {t.common.spent}{" "}
              <span className="ml-1 text-lg font-bold tabular-nums text-ink">
                {formatSigned(-totals.total_expense, totalsCurrency)}
              </span>
            </p>
            {hasUpcoming && (
              <p className="text-muted">
                {t.dashboard.upcoming}{" "}
                <span className="ml-1 text-lg font-bold tabular-nums text-ink">
                  {formatSigned(upcoming, totalsCurrency)}
                </span>
              </p>
            )}
          </div>
        )}
      </div>
      {totals && missingRates.length > 0 && (
        <p className="mt-1 text-sm text-muted">
          {t.transactions.missingRates(missingRates.join(", "))}
        </p>
      )}

      <div
        className={cn(
          "mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5",
          tags.length
            ? "md:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_repeat(4,10rem)]"
            : "md:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_repeat(3,11rem)]"
        )}
      >
        <TextInput
          type="search"
          aria-label={t.transactions.search}
          placeholder={t.transactions.search}
          maxLength={100}
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          className={cn(
            "mt-0!",
            tags.length ? "md:col-span-4 xl:col-span-1" : "md:col-span-3 lg:col-span-1"
          )}
        />
        <button
          type="button"
          aria-expanded={showFilters}
          aria-controls="transaction-filters"
          onClick={() => setShowFilters((current) => !current)}
          className={cn(secondaryButtonClass, "md:hidden")}
        >
          {t.transactions.filters(activeFilters)}
        </button>
        <div
          id="transaction-filters"
          className={cn("col-span-full gap-2.5 md:contents", showFilters ? "grid" : "hidden")}
        >
          <SelectInput
            aria-label={t.common.type}
            value={filters.type}
            onChange={(event) =>
              setFilters({ ...filters, type: event.target.value as "" | TransactionType })
            }
            className="mt-0!"
          >
            <option value="">{t.transactions.allTypes}</option>
            <option value="EXPENSE">{t.transactions.expenses}</option>
            <option value="INCOME">{t.common.income}</option>
            <option value="TRANSFER">{t.transactions.transfers}</option>
          </SelectInput>
          <SelectInput
            aria-label={t.common.account}
            value={filters.accountId}
            onChange={(event) => setFilters({ ...filters, accountId: event.target.value })}
            className="mt-0!"
          >
            <option value="">{t.transactions.allAccounts}</option>
            {selectableAccounts(accounts).map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
            {archivedAccounts.length > 0 && (
              <optgroup label={t.transactions.archivedAccounts}>
                {archivedAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </optgroup>
            )}
          </SelectInput>
          <SelectInput
            aria-label={t.common.category}
            value={filters.categoryId}
            onChange={(event) => setFilters({ ...filters, categoryId: event.target.value })}
            className="mt-0!"
          >
            <option value="">{t.transactions.allCategories}</option>
            <option value={NO_CATEGORY}>{t.common.uncategorized}</option>
            {categories
              .filter((category) => !category.is_archived)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            {archivedCategories.length > 0 && (
              <optgroup label={t.transactions.archivedCategories}>
                {archivedCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </optgroup>
            )}
          </SelectInput>
          {tags.length > 0 && (
            <SelectInput
              aria-label={t.common.tags}
              value={filters.tagId}
              onChange={(event) => setFilters({ ...filters, tagId: event.target.value })}
              className="mt-0!"
            >
              <option value="">{t.transactions.allTags}</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </SelectInput>
          )}
        </div>
      </div>

      <div aria-live="polite">
        {(search || isFiltered) && transactionsQuery.isSuccess && (
          <p className="mt-2 text-muted">
            {totalsQuery.isSuccess && !totalsQuery.isPlaceholderData
              ? t.transactions.found(totalsQuery.data.count)
              : hasNextPage
                ? t.transactions.firstShown(count)
                : t.transactions.found(count)}{" "}
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-11 px-1 font-semibold text-action underline"
            >
              {t.transactions.clear}
            </button>
          </p>
        )}
      </div>

      {transactionsQuery.isPending || accountsQuery.isPending ? (
        <LoadingState />
      ) : accountsQuery.isError && !accountsQuery.data ? (
        <RetryError error={accountsQuery.error} onRetry={() => accountsQuery.refetch()} />
      ) : transactionsQuery.isError && !count ? (
        <RetryError error={transactionsQuery.error} onRetry={() => transactionsQuery.refetch()} />
      ) : !count ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={search || isFiltered ? t.transactions.notFoundTitle : t.transactions.emptyTitle}
          description={
            search || isFiltered
              ? t.transactions.notFoundDescription
              : t.transactions.emptyDescription
          }
        />
      ) : (
        <div
          aria-busy={transactionsQuery.isPlaceholderData}
          className={cn(
            "transition-opacity duration-150",
            transactionsQuery.isPlaceholderData && "opacity-60"
          )}
        >
          {days.map(([day, group], index) => {
            // The last day may go on in the next page
            const isComplete = !hasNextPage || index < days.length - 1;
            const spent = !search && !isFiltered && isComplete ? spentIn(group) : null;
            return (
              <section key={day}>
                <div className="flex justify-between gap-4 border-b border-line pb-1.5 pt-5 text-[15px] sm:px-3">
                  <h3 className="font-semibold">
                    {formatDay(day, today)}
                    {day > today && (
                      <span className="font-normal text-muted"> ({t.strip.upcoming})</span>
                    )}
                  </h3>
                  {spent && <span className="tabular-nums text-muted">{spent}</span>}
                </div>
                <ul>
                  {group.map((transaction) => (
                    <li key={transaction.id}>
                      <TransactionRow
                        transaction={transaction}
                        accounts={accountsById}
                        categories={categoriesById}
                        currency={currencyOf(transaction)}
                        onOpen={() => setEditing(transaction)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {transactionsQuery.isFetchNextPageError && (
            <div className="mt-4">
              <ErrorState message={errorMessage(transactionsQuery.error)} />
            </div>
          )}
          {hasNextPage && (
            <div className="mt-6 text-center">
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={transactionsQuery.isFetchingNextPage}
                onClick={() => transactionsQuery.fetchNextPage()}
              >
                {transactionsQuery.isFetchingNextPage ? t.common.loading : t.transactions.showMore}
              </button>
            </div>
          )}
        </div>
      )}

      {editing !== undefined && canOpenForm && (
        <TransactionDialog
          transaction={editing}
          accounts={selectableAccounts(accounts, editing)}
          defaultAccountId={startingAccountId(accounts, latestQuery.data)}
          categories={categories}
          onClose={() => setEditing(undefined)}
          onSaved={(saved) => {
            const savedMonth = monthIn(timeZone, new Date(saved.date));
            // Show a new transaction where it ended up
            if (!editing) {
              selectMonth(savedMonth, NO_FILTERS);
            }
            if (editing && !search && savedMonth !== month) {
              // It is no longer in this list: say where it went
              const name = `${monthName(`${savedMonth}-01`)} ${savedMonth.slice(0, 4)}`;
              notify(t.notices.transactionMoved, {
                label: t.notices.goToMonth(name),
                onClick: () => selectMonth(savedMonth, NO_FILTERS),
              });
            } else {
              notify(t.notices.transactionSaved);
            }
            setEditing(undefined);
          }}
          onDelete={askDelete}
        />
      )}
      {confirmDialog}
    </div>
  );
}

/** One transaction of the list; a click opens it. */
function TransactionRow({
  transaction,
  accounts,
  categories,
  currency,
  onOpen,
}: {
  transaction: Transaction;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  currency: string | undefined;
  onOpen: () => void;
}) {
  const { t, formatCurrency, formatSigned } = useI18n();
  const { title, note, category, account } = describeTransaction(
    transaction,
    accounts,
    categories,
    t
  );
  const amount = Number(transaction.amount);
  const isTransfer = transaction.type === "TRANSFER";
  const color = categories.get(transaction.category_id ?? "")?.color ?? DEFAULT_COLOR;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 rounded-md py-2 text-left hover:bg-panel sm:px-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem]"
    >
      <span className="min-w-0 font-medium wrap-anywhere">
        {title}
        {note && <span className="block text-sm font-normal text-muted">{note}</span>}
        <TagNames tags={transaction.tags} />
        <span className="block text-sm font-normal text-muted md:hidden">
          {category}, {account}
        </span>
      </span>
      <span className="hidden min-w-0 text-[15px] text-muted wrap-anywhere md:block">
        {!isTransfer && transaction.category_id && (
          <span
            aria-hidden="true"
            className="mr-2 inline-block h-2.5 w-2.5 rounded-xs"
            style={{ backgroundColor: color }}
          />
        )}
        {category}
      </span>
      <span className="hidden min-w-0 text-[15px] text-muted wrap-anywhere md:block">{account}</span>
      <span
        className={cn(
          "whitespace-nowrap text-right font-semibold tabular-nums",
          transaction.type === "INCOME" && "text-income",
          isTransfer && "text-transfer"
        )}
      >
        {isTransfer
          ? formatCurrency(amount, currency)
          : formatSigned(transaction.type === "INCOME" ? amount : -amount, currency)}
      </span>
    </button>
  );
}
