"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Landmark, Pencil, Plus } from "lucide-react";
import { allAccountsQuery } from "../../lib/accounts";
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import { CURRENCIES } from "../../lib/currencies";
import { fitAmount } from "../../lib/utils";
import type { Messages } from "../../lib/i18n/messages";
import type {
  Account,
  AccountCreatePayload,
  AccountType,
  AccountUpdatePayload,
} from "../../types/account";
import type { DashboardSummary } from "../../types/analytics";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import { PageHeader } from "../shared/page-header";
import { Modal } from "../shared/modal";
import { useConfirm } from "../shared/use-confirm";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { AccountNote } from "./account-note";

/** Types of account of the form. */
const getAccountTypes = (t: Messages): Array<{ value: AccountType; label: string }> => [
  { value: "CHECKING", label: t.accountTypes.CHECKING },
  { value: "SAVINGS", label: t.accounts.savingsAccount },
  { value: "CREDIT_CARD", label: t.accountTypes.CREDIT_CARD },
  { value: "CASH", label: t.accountTypes.CASH },
  { value: "INVESTMENT", label: t.accountTypes.INVESTMENT },
];

const noteButtonClass =
  "flex h-11 w-11 items-center justify-center rounded-md outline-current transition-colors hover:bg-current/15";

/**
 * The user's financial accounts with their balances, a form to add and edit
 * them, and the archived ones to restore.
 */
export default function AccountsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, currencyLabel } = useI18n();
  const { confirm, confirmDialog } = useConfirm();
  const notify = useNotify();
  const baseCurrency = user?.base_currency ?? "EUR";
  const [open, setOpen] = useState(false);
  // Account in the form, or null for a new one
  const [editing, setEditing] = useState<Account | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("CHECKING");
  const [currency, setCurrency] = useState(baseCurrency);
  const [initialBalance, setInitialBalance] = useState("0");
  const [color, setColor] = useState(DEFAULT_COLOR);

  const accountsQuery = useQuery(allAccountsQuery);
  const accounts = accountsQuery.data?.filter((account) => !account.is_archived) ?? [];
  const archived = accountsQuery.data?.filter((account) => account.is_archived) ?? [];
  // The backend converts the balances to the base currency
  const summaryQuery = useQuery<DashboardSummary>({
    queryKey: ["dashboard-summary"],
    queryFn: () => api.get<DashboardSummary>("/analytics/summary"),
  });

  const refresh = () =>
    Promise.all(
      [["accounts"], ["dashboard-summary"], ["dashboard-daily"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey })
      )
    );
  const closeForm = async () => {
    await refresh();
    setOpen(false);
    notify(t.notices.accountSaved);
  };
  const createAccount = useMutation({
    mutationFn: (payload: AccountCreatePayload) =>
      api.post<Account>("/accounts", payload),
    onSuccess: closeForm,
  });
  const updateAccount = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: AccountUpdatePayload }) =>
      api.patch<Account>(`/accounts/${id}`, changes),
    onSuccess: closeForm,
  });
  const saveAccount = editing ? updateAccount : createAccount;

  const archiveAccount = useMutation({
    mutationFn: (id: string) => api.delete<Account>(`/accounts/${id}`),
    onSuccess: async () => {
      await refresh();
      notify(t.notices.accountArchived);
    },
  });
  const restoreAccount = useMutation({
    mutationFn: (id: string) => api.patch<Account>(`/accounts/${id}`, { is_archived: false }),
    onSuccess: async () => {
      await refresh();
      notify(t.notices.accountRestored);
    },
  });

  const openForm = (account: Account | null) => {
    setEditing(account);
    setName(account?.name ?? "");
    setType(account?.type ?? "CHECKING");
    setCurrency(account?.currency ?? baseCurrency);
    setInitialBalance(account ? String(account.initial_balance) : "0");
    setColor(account?.color ?? DEFAULT_COLOR);
    createAccount.reset();
    updateAccount.reset();
    setOpen(true);
  };

  const askArchive = (account: Account) =>
    confirm({
      title: t.accounts.archiveTitle,
      message: t.accounts.archiveMessage(account.name),
      confirmLabel: t.accounts.archive,
      onConfirm: () => archiveAccount.mutateAsync(account.id),
    });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (editing) {
      updateAccount.mutate({
        id: editing.id,
        changes: { name: name.trim(), type, initial_balance: Number(initialBalance), color },
      });
      return;
    }
    createAccount.mutate({
      name: name.trim(),
      type,
      currency: currency.toUpperCase(),
      initial_balance: Number(initialBalance),
      color,
    });
  };

  // What the correction of the initial balance adds to the current one
  const balanceChange = editing ? Number(initialBalance) - Number(editing.initial_balance) : 0;

  const missingRates = summaryQuery.data?.unconverted_currencies ?? [];
  const total = summaryQuery.data
    ? formatCurrency(summaryQuery.data.net_worth, baseCurrency)
    : "—";

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.accounts.title}
        description={t.accounts.description}
        action={
          <button className={primaryButtonClass} onClick={() => openForm(null)}>
            <Plus className="h-4 w-4" /> {t.accounts.newAccount}
          </button>
        }
      />

      <section className="@container">
        <p className="text-muted">{t.accounts.total}</p>
        <p
          className="mt-1 whitespace-nowrap font-bold leading-tight tracking-tight tabular-nums font-stretch-[115%] [--amount-size:34px] sm:[--amount-size:44px]"
          style={fitAmount(total)}
        >
          {total}
        </p>
        <p className="mt-1 text-[15px] text-muted">
          {summaryQuery.isError ? t.accounts.totalError : t.accounts.totalHint}
        </p>
        {missingRates.length > 0 && (
          <p className="mt-2 text-[15px] text-warning">
            {t.accounts.missingRates(missingRates.join(", "))}{" "}
            <Link href="/settings" className="font-semibold underline">
              {t.common.addRate}
            </Link>
          </p>
        )}
      </section>

      {accountsQuery.isLoading ? (
        <LoadingState shape="notes" />
      ) : accountsQuery.isError ? (
        <ErrorState message={errorMessage(accountsQuery.error)} />
      ) : !accounts.length ? (
        <EmptyState
          icon={Landmark}
          title={t.accounts.emptyTitle}
          description={t.accounts.emptyDescription}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {accounts.map((account) => (
            <li key={account.id}>
              <AccountNote
                accountId={account.id}
                color={account.color}
                title={account.name}
                amount={formatCurrency(account.current_balance, account.currency)}
                linked
                size="medium"
                action={
                  <span className="flex">
                    <button
                      type="button"
                      title={t.accounts.edit}
                      aria-label={t.accounts.editNamed(account.name)}
                      onClick={() => openForm(account)}
                      className={noteButtonClass}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title={t.accounts.archive}
                      aria-label={t.accounts.archiveNamed(account.name)}
                      disabled={archiveAccount.isPending}
                      onClick={() => askArchive(account)}
                      className={noteButtonClass}
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  </span>
                }
              >
                {t.accountTypes[account.type]}
              </AccountNote>
            </li>
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold tracking-tight">{t.accounts.archivedTitle}</h2>
          <p className="mt-1 text-[15px] text-muted">{t.accounts.archivedHint}</p>
          <div className="mt-3">
            <FormError
              message={restoreAccount.isError ? errorMessage(restoreAccount.error) : null}
            />
          </div>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {archived.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-4 py-2">
                <Link
                  href={`/accounts/${account.id}`}
                  className="flex min-h-11 min-w-0 flex-col justify-center hover:underline"
                >
                  <span className="font-semibold wrap-anywhere">{account.name}</span>
                  <span className="text-sm text-muted tabular-nums">
                    {t.accountTypes[account.type]} ·{" "}
                    {formatCurrency(account.current_balance, account.currency)}
                  </span>
                </Link>
                <button
                  type="button"
                  aria-label={t.common.restoreNamed(account.name)}
                  disabled={restoreAccount.isPending}
                  onClick={() => restoreAccount.mutate(account.id)}
                  className={secondaryButtonClass}
                >
                  <ArchiveRestore className="h-4 w-4" /> {t.common.restore}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? t.accounts.editTitle : t.accounts.addTitle}
        description={editing ? t.accounts.editDescription : t.accounts.addDescription}
      >
        <form className="space-y-5" onSubmit={handleSubmit}>
          <Field label={t.accounts.name} htmlFor="account-name">
            <TextInput
              id="account-name"
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t.accounts.namePlaceholder}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.accounts.type} htmlFor="account-type">
              <SelectInput
                id="account-type"
                value={type}
                onChange={(event) => setType(event.target.value as AccountType)}
              >
                {getAccountTypes(t).map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={t.common.currency} htmlFor="account-currency">
              <SelectInput
                id="account-currency"
                disabled={!!editing}
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                {CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {currencyLabel(code)}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t.accounts.initialBalance}
              htmlFor="initial-balance"
              hint={
                editing && balanceChange
                  ? t.accounts.newBalance(
                      formatCurrency(editing.current_balance, editing.currency),
                      formatCurrency(
                        Number(editing.current_balance) + balanceChange,
                        editing.currency
                      )
                    )
                  : undefined
              }
            >
              <TextInput
                id="initial-balance"
                required
                type="number"
                step="0.01"
                value={initialBalance}
                onChange={(event) => setInitialBalance(event.target.value)}
              />
            </Field>
            <Field label={t.common.color} htmlFor="account-color">
              <TextInput
                id="account-color"
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                className="h-[42px] p-1.5"
              />
            </Field>
          </div>
          <FormError
            message={saveAccount.isError ? errorMessage(saveAccount.error) : null}
          />
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={saveAccount.isPending}>
              {saveAccount.isPending
                ? t.common.saving
                : editing
                  ? t.common.save
                  : t.accounts.create}
            </button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
