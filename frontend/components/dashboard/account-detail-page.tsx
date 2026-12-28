"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftRight, Download, Plus, Upload } from "lucide-react";
import { accountTypeMeta } from "../../lib/accounts";
import { api } from "../../lib/api-client";
import { downloadFile, fileNamePart } from "../../lib/files";
import { DEFAULT_COLOR, readablePair } from "../../lib/colors";
import {
  MOVEMENT_KEYS,
  balanceChange,
  describeTransaction,
  groupByDay,
  isIncomingTransfer,
} from "../../lib/transactions";
import { cn, formatCurrency, formatDate, formatDay, formatSigned, todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type { Transaction } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { FormError, primaryButtonClass, secondaryButtonClass } from "../shared/form-controls";
import { PageHeader } from "../shared/page-header";
import { useConfirm } from "../shared/use-confirm";
import { ImportDialog } from "./import-dialog";
import { TransactionDialog } from "./transaction-dialog";

const PAGE_SIZE = 50;

/** Message to show for a failed request. */
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

/** Error with a button to load the data again. */
function RetryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="mt-6">
      <ErrorState message={errorMessage(error)} />
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 min-h-11 font-semibold text-action underline"
      >
        Riprova
      </button>
    </div>
  );
}

/** One account: its balance and all its transactions, to record and edit them. */
export default function AccountDetailPage({ accountId }: { accountId: string }) {
  // Archived accounts too: they keep their page, and appear in old transfers
  const accountsQuery = useQuery<Account[]>({
    queryKey: ["accounts", { includeArchived: true }],
    queryFn: () => api.get<Account[]>("/accounts", { params: { include_archived: true } }),
  });
  const account = accountsQuery.data?.find((item) => item.id === accountId);

  return (
    <div>
      <Link
        href="/accounts"
        className="mb-2 inline-flex min-h-11 items-center gap-2 font-semibold text-action hover:text-action-hover"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Tutti i conti
      </Link>
      {account ? (
        <AccountDetail account={account} accounts={accountsQuery.data ?? []} />
      ) : accountsQuery.isPending ? (
        <LoadingState />
      ) : accountsQuery.isError ? (
        <RetryError error={accountsQuery.error} onRetry={() => accountsQuery.refetch()} />
      ) : (
        <PageHeader
          title="Conto non trovato"
          description="Il conto non esiste o non è tra i tuoi."
        />
      )}
    </div>
  );
}

/** Content of the page, once the account is loaded; `accounts` includes the archived ones. */
function AccountDetail({ account, accounts }: { account: Account; accounts: Account[] }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  // Transaction in the form: null for a new one, undefined while it is closed
  const [editing, setEditing] = useState<Transaction | null | undefined>(undefined);

  const [importing, setImporting] = useState(false);

  const timeZone = user?.timezone;
  const today = todayIn(timeZone);

  const transactionsQuery = useInfiniteQuery({
    queryKey: ["transactions", { accountId: account.id }],
    queryFn: ({ pageParam }) =>
      api.get<Transaction[]>("/transactions", {
        params: { account_id: account.id, limit: PAGE_SIZE, offset: pageParam },
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === PAGE_SIZE ? pages.length * PAGE_SIZE : undefined,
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

  const exportTransactions = useMutation({
    mutationFn: () =>
      downloadFile(
        `/accounts/${account.id}/transactions/export`,
        `movimenti-${fileNamePart(account.name)}-${today}.xlsx`
      ),
  });

  const accountsById = useMemo(
    () => new Map(accounts.map((item) => [item.id, item])),
    [accounts]
  );
  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category])),
    [categoriesQuery.data]
  );
  const days = useMemo(
    () => groupByDay(transactionsQuery.data?.pages.flat() ?? [], timeZone),
    [transactionsQuery.data, timeZone]
  );

  // Archived accounts can be chosen only where the transaction already uses them
  const selectableAccounts = accounts.filter(
    (item) =>
      !item.is_archived ||
      item.id === editing?.account_id ||
      item.id === editing?.destination_account_id
  );

  const askDelete = (transaction: Transaction) => {
    const { title } = describeTransaction(transaction, accountsById, categoriesById);
    const currency = accountsById.get(transaction.account_id)?.currency ?? account.currency;
    confirm({
      title: "Eliminare il movimento?",
      message: `“${title}” del ${formatDate(transaction.date)}, ${formatCurrency(transaction.amount, currency)}, verrà eliminato definitivamente e i saldi saranno ricalcolati.`,
      confirmLabel: "Elimina movimento",
      danger: true,
      onConfirm: () => deleteTransaction.mutateAsync(transaction.id),
    });
  };

  const meta = accountTypeMeta[account.type];
  const Icon = meta.icon;

  return (
    <>
      <PageHeader
        title={account.name}
        description={account.is_archived ? `${meta.label}, archiviato` : meta.label}
        action={
          !account.is_archived && (
            <button type="button" className={primaryButtonClass} onClick={() => setEditing(null)}>
              <Plus className="h-4 w-4" /> Nuovo movimento
            </button>
          )
        }
      />

      <section
        aria-label="Saldo"
        className="mt-7 flex items-center justify-between gap-5 rounded-3xl bg-panel p-6 sm:p-8"
      >
        <div>
          <p className="text-muted">Saldo attuale</p>
          <p className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
            {formatSigned(account.current_balance, account.currency, "negative")}
          </p>
          <p className="mt-2 text-sm text-muted">
            Saldo iniziale{" "}
            <span className="font-semibold tabular-nums">
              {formatSigned(account.initial_balance, account.currency, "negative")}
            </span>
          </p>
        </div>
        <div
          aria-hidden="true"
          className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-2xl sm:flex"
          style={readablePair(account.color)}
        >
          <Icon className="h-8 w-8" />
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold tracking-tight">Movimenti</h2>
        <div className="flex flex-wrap gap-3">
          {!account.is_archived && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setImporting(true)}
            >
              <Upload className="h-4 w-4" aria-hidden="true" /> Importa da Excel
            </button>
          )}
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={exportTransactions.isPending || !days.length}
            onClick={() => exportTransactions.mutate()}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exportTransactions.isPending ? "Esportazione…" : "Esporta in Excel"}
          </button>
        </div>
      </div>
      {exportTransactions.isError && (
        <div className="mt-3">
          <FormError message={errorMessage(exportTransactions.error)} />
        </div>
      )}
      {transactionsQuery.isPending ? (
        <LoadingState />
      ) : transactionsQuery.isError && !days.length ? (
        <RetryError error={transactionsQuery.error} onRetry={() => transactionsQuery.refetch()} />
      ) : !days.length ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="Nessun movimento su questo conto"
          description="Qui compariranno le entrate, le spese e i trasferimenti del conto."
        />
      ) : (
        <>
          {days.map(([day, group]) => (
            <section key={day}>
              <h3 className="border-b border-line pb-1.5 pt-5 text-[15px] font-semibold sm:px-3">
                {formatDay(day, today)}
              </h3>
              <ul>
                {group.map((transaction) => (
                  <li key={transaction.id}>
                    <AccountTransactionRow
                      transaction={transaction}
                      account={account}
                      accounts={accountsById}
                      categories={categoriesById}
                      onOpen={() => setEditing(transaction)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {transactionsQuery.isFetchNextPageError && (
            <div className="mt-4">
              <ErrorState message={errorMessage(transactionsQuery.error)} />
            </div>
          )}
          {transactionsQuery.hasNextPage && (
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
        </>
      )}

      {editing !== undefined && (
        <TransactionDialog
          transaction={editing}
          accounts={selectableAccounts}
          defaultAccountId={account.id}
          categories={categoriesQuery.data ?? []}
          onClose={() => setEditing(undefined)}
          onSaved={() => setEditing(undefined)}
          onDelete={askDelete}
        />
      )}
      {importing && (
        <ImportDialog
          account={account}
          accounts={accountsById}
          categories={categoriesById}
          onClose={() => setImporting(false)}
        />
      )}
      {confirmDialog}
    </>
  );
}

/** One transaction, with its effect on the balance of `account`; a click opens it. */
function AccountTransactionRow({
  transaction,
  account,
  accounts,
  categories,
  onOpen,
}: {
  transaction: Transaction;
  account: Account;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  onOpen: () => void;
}) {
  const texts = describeTransaction(transaction, accounts, categories);
  const title = isIncomingTransfer(transaction, account.id) ? `Da ${texts.account}` : texts.title;
  const isTransfer = transaction.type === "TRANSFER";
  const color = categories.get(transaction.category_id ?? "")?.color ?? DEFAULT_COLOR;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 rounded-md py-2 text-left hover:bg-panel sm:px-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_8.5rem]"
    >
      <span className="min-w-0 font-medium wrap-anywhere">
        {title}
        {texts.note && <span className="block text-sm font-normal text-muted">{texts.note}</span>}
        <span className="block text-sm font-normal text-muted md:hidden">{texts.category}</span>
      </span>
      <span className="hidden min-w-0 text-[15px] text-muted wrap-anywhere md:block">
        {!isTransfer && transaction.category_id && (
          <span
            aria-hidden="true"
            className="mr-2 inline-block h-2.5 w-2.5 rounded-xs"
            style={{ backgroundColor: color }}
          />
        )}
        {texts.category}
      </span>
      <span
        className={cn(
          "whitespace-nowrap text-right font-semibold tabular-nums",
          transaction.type === "INCOME" && "text-income",
          isTransfer && "text-transfer"
        )}
      >
        {formatSigned(balanceChange(transaction, account.id), account.currency)}
      </span>
    </button>
  );
}
