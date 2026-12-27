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
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import { monthBounds, monthIn } from "../../lib/months";
import { MOVEMENT_KEYS, describeTransaction } from "../../lib/transactions";
import {
  cn,
  formatCurrency,
  formatDate,
  formatDay,
  formatSigned,
  monthName,
  todayIn,
} from "../../lib/utils";
import type { Account } from "../../types/account";
import type { MonthlyTrendResponse } from "../../types/analytics";
import type { Category } from "../../types/category";
import type { Transaction, TransactionType } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { SelectInput, TextInput, primaryButtonClass, secondaryButtonClass } from "../shared/form-controls";
import { PageHeader } from "../shared/page-header";
import { useConfirm } from "../shared/use-confirm";
import { MonthPicker } from "./month-picker";
import { TransactionDialog } from "./transaction-dialog";

const PAGE_SIZE = 50;

const NO_FILTERS = { type: "" as "" | TransactionType, accountId: "", categoryId: "" };

/** Message to show for a failed request. */
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

/** `value`, once it has not changed for `delay` milliseconds. */
function useDebounced(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * The transactions of a month grouped by day, or those of every month that
 * match a search, with filters and the form to record and edit them.
 *
 * With `startNew` the page opens with the form for a new transaction.
 */
export default function TransactionsPage({ startNew = false }: { startNew?: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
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
  const month = pickedMonth ?? monthIn(timeZone);
  const typedSearch = searchText.trim();
  const debouncedSearch = useDebounced(typedSearch);
  // Emptying the field goes back to the month at once
  const search = typedSearch && debouncedSearch;
  const isFiltered = Object.values(filters).some(Boolean);

  const transactionsQuery = useInfiniteQuery({
    queryKey: ["transactions", search ? { search } : { month, timeZone }, filters],
    queryFn: ({ pageParam }) =>
      api.get<Transaction[]>("/transactions", {
        params: {
          ...(search ? { search } : monthBounds(month, timeZone)),
          tx_type: filters.type,
          account_id: filters.accountId,
          category_id: filters.categoryId,
          limit: PAGE_SIZE,
          offset: pageParam,
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === PAGE_SIZE ? pages.length * PAGE_SIZE : undefined,
    placeholderData: keepPreviousData,
  });
  const trendsQuery = useQuery<MonthlyTrendResponse>({
    queryKey: ["analytics-trends"],
    queryFn: () => api.get<MonthlyTrendResponse>("/analytics/trends", { params: { months: 12 } }),
  });
  const accountsQuery = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });

  const deleteTransaction = useMutation({
    mutationFn: (id: string) => api.delete(`/transactions/${id}`),
    onSuccess: async () => {
      setEditing(undefined);
      await Promise.all(
        MOVEMENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      );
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
  const days = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const transaction of transactions) {
      const day = todayIn(timeZone, new Date(transaction.date));
      const group = groups.get(day);
      if (group) group.push(transaction);
      else groups.set(day, [transaction]);
    }
    return [...groups];
  }, [transactions, timeZone]);

  const currencyOf = (transaction: Transaction) =>
    accountsById.get(transaction.account_id)?.currency ?? user?.base_currency ?? "EUR";

  /** What was spent in a day, or null if nothing or in different currencies. */
  const spentIn = (group: Transaction[]): string | null => {
    const expenses = group.filter((transaction) => transaction.type === "EXPENSE");
    const currencies = new Set(expenses.map(currencyOf));
    if (currencies.size !== 1) return null;
    const total = expenses.reduce((sum, transaction) => sum + Number(transaction.amount), 0);
    return formatSigned(-total, [...currencies][0]);
  };

  const monthTotals = trendsQuery.data?.data.find(
    (item) => `${item.year}-${String(item.month).padStart(2, "0")}` === month
  );
  const missingRates = trendsQuery.data?.unconverted_currencies ?? [];

  const selectMonth = (value: string) => {
    setPickedMonth(value);
    setSearchText("");
  };

  const clearFilters = () => {
    setSearchText("");
    setFilters(NO_FILTERS);
  };

  const askDelete = (transaction: Transaction) => {
    const { title } = describeTransaction(transaction, accountsById, categoriesById);
    confirm({
      title: "Eliminare il movimento?",
      message: `“${title}” del ${formatDate(transaction.date)}, ${formatCurrency(transaction.amount, currencyOf(transaction))}, verrà eliminato definitivamente e i saldi saranno ricalcolati.`,
      confirmLabel: "Elimina movimento",
      danger: true,
      onConfirm: () => deleteTransaction.mutateAsync(transaction.id),
    });
  };

  const { hasNextPage } = transactionsQuery;
  const count = transactions.length;
  const activeFilters = Object.values(filters).filter(Boolean).length;

  return (
    <div>
      <PageHeader
        title="Movimenti"
        action={
          <button type="button" className={primaryButtonClass} onClick={() => setEditing(null)}>
            <Plus className="h-4 w-4" /> Nuovo movimento
          </button>
        }
      />

      <div className="mt-7">
        <MonthPicker selected={search ? null : month} onSelect={selectMonth} />
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-x-9 gap-y-2">
        <h2 className="w-full text-2xl font-bold tracking-tight sm:mr-auto sm:w-auto">
          {search ? "Risultati in tutti i mesi" : `${monthName(`${month}-01`)} ${month.slice(0, 4)}`}
        </h2>
        {!search && !isFiltered && monthTotals && (
          <>
            <p className="text-muted">
              Entrate{" "}
              <span className="ml-1 text-lg font-bold tabular-nums text-income">
                {formatSigned(monthTotals.total_income, trendsQuery.data?.base_currency ?? "EUR")}
              </span>
            </p>
            <p className="text-muted">
              Speso{" "}
              <span className="ml-1 text-lg font-bold tabular-nums text-ink">
                {formatSigned(-monthTotals.total_expense, trendsQuery.data?.base_currency ?? "EUR")}
              </span>
            </p>
          </>
        )}
      </div>
      {!search && !isFiltered && monthTotals && missingRates.length > 0 && (
        <p className="mt-1 text-sm text-muted">
          I totali non comprendono gli importi in {missingRates.join(", ")}: manca il tasso di cambio.
        </p>
      )}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5 md:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_repeat(3,11rem)]">
        <TextInput
          type="search"
          aria-label="Cerca in tutti i mesi"
          placeholder="Cerca in tutti i mesi"
          maxLength={100}
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          className="mt-0! md:col-span-3 lg:col-span-1"
        />
        <button
          type="button"
          aria-expanded={showFilters}
          aria-controls="transaction-filters"
          onClick={() => setShowFilters((current) => !current)}
          className={cn(secondaryButtonClass, "md:hidden")}
        >
          {activeFilters ? `Filtri (${activeFilters})` : "Filtri"}
        </button>
        <div
          id="transaction-filters"
          className={cn("col-span-full gap-2.5 md:contents", showFilters ? "grid" : "hidden")}
        >
          <SelectInput
            aria-label="Tipo"
            value={filters.type}
            onChange={(event) =>
              setFilters({ ...filters, type: event.target.value as "" | TransactionType })
            }
            className="mt-0!"
          >
            <option value="">Tutti i tipi</option>
            <option value="EXPENSE">Uscite</option>
            <option value="INCOME">Entrate</option>
            <option value="TRANSFER">Trasferimenti</option>
          </SelectInput>
          <SelectInput
            aria-label="Conto"
            value={filters.accountId}
            onChange={(event) => setFilters({ ...filters, accountId: event.target.value })}
            className="mt-0!"
          >
            <option value="">Tutti i conti</option>
            {accountsQuery.data?.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            aria-label="Categoria"
            value={filters.categoryId}
            onChange={(event) => setFilters({ ...filters, categoryId: event.target.value })}
            className="mt-0!"
          >
            <option value="">Tutte le categorie</option>
            {categoriesQuery.data?.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </SelectInput>
        </div>
      </div>

      <div aria-live="polite">
        {(search || isFiltered) && transactionsQuery.isSuccess && (
          <p className="mt-2 text-muted">
            {hasNextPage
              ? `Mostrati i primi ${count} movimenti.`
              : count === 1
                ? "1 movimento trovato."
                : `${count} movimenti trovati.`}{" "}
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-11 px-1 font-semibold text-action underline"
            >
              Azzera
            </button>
          </p>
        )}
      </div>

      {transactionsQuery.isPending ? (
        <LoadingState />
      ) : transactionsQuery.isError && !count ? (
        <div className="mt-6">
          <ErrorState message={errorMessage(transactionsQuery.error)} />
          <button
            type="button"
            onClick={() => transactionsQuery.refetch()}
            className="mt-2 min-h-11 font-semibold text-action underline"
          >
            Riprova
          </button>
        </div>
      ) : !count ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={search || isFiltered ? "Nessun movimento trovato" : "Nessun movimento in questo mese"}
          description={
            search || isFiltered
              ? "Prova con un altro testo o azzera i filtri."
              : "Registra un'entrata, una spesa o un trasferimento, oppure scegli un altro mese."
          }
        />
      ) : (
        <div
          aria-busy={transactionsQuery.isPlaceholderData}
          className={cn(transactionsQuery.isPlaceholderData && "opacity-60")}
        >
          {days.map(([day, group], index) => {
            // The last day may go on in the next page
            const isComplete = !hasNextPage || index < days.length - 1;
            const spent = !search && !isFiltered && isComplete ? spentIn(group) : null;
            return (
              <section key={day}>
                <div className="flex justify-between gap-4 border-b border-line pb-1.5 pt-5 text-[15px] sm:px-3">
                  <h3 className="font-semibold">{formatDay(day, today)}</h3>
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
                {transactionsQuery.isFetchingNextPage ? "Caricamento…" : "Mostra altri movimenti"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* The form starts from the first account, so it waits for them */}
      {editing !== undefined && accountsQuery.data && (
        <TransactionDialog
          transaction={editing}
          accounts={accountsQuery.data}
          categories={categoriesQuery.data ?? []}
          onClose={() => setEditing(undefined)}
          onSaved={(saved) => {
            // Show a new transaction where it ended up
            if (!editing) {
              selectMonth(monthIn(timeZone, new Date(saved.date)));
              setFilters(NO_FILTERS);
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
  currency: string;
  onOpen: () => void;
}) {
  const { title, note, category, account } = describeTransaction(transaction, accounts, categories);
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
