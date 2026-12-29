"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Landmark, Plus } from "lucide-react";
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import { fitAmount } from "../../lib/utils";
import type { Messages } from "../../lib/i18n/messages";
import type { Account, AccountCreatePayload, AccountType } from "../../types/account";
import type { DashboardSummary } from "../../types/analytics";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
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

/** Currencies of the form. */
const ACCOUNT_CURRENCIES = ["EUR", "USD", "GBP", "CHF"];

/** List of the user's financial accounts with balances, and a form to add one. */
export default function AccountsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, currencyLabel } = useI18n();
  const { confirm, confirmDialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("CHECKING");
  const [currency, setCurrency] = useState("EUR");
  const [initialBalance, setInitialBalance] = useState("0");
  const [color, setColor] = useState(DEFAULT_COLOR);

  const accountsQuery = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
  // The backend converts the balances to the base currency
  const summaryQuery = useQuery<DashboardSummary>({
    queryKey: ["dashboard-summary"],
    queryFn: () => api.get<DashboardSummary>("/analytics/summary"),
  });

  const createAccount = useMutation({
    mutationFn: (payload: AccountCreatePayload) =>
      api.post<Account>("/accounts", payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-daily"] }),
      ]);
      setOpen(false);
      setName("");
      setInitialBalance("0");
    },
  });

  const archiveAccount = useMutation({
    mutationFn: (id: string) => api.delete<Account>(`/accounts/${id}`),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-daily"] }),
      ]);
    },
  });

  const openForm = () => {
    setName("");
    setType("CHECKING");
    setCurrency("EUR");
    setInitialBalance("0");
    setColor(DEFAULT_COLOR);
    setOpen(true);
  };

  const askArchive = (account: Account) =>
    confirm({
      title: t.accounts.archiveTitle,
      message: t.accounts.archiveMessage(account.name),
      confirmLabel: t.accounts.archive,
      danger: true,
      onConfirm: () => archiveAccount.mutateAsync(account.id),
    });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    createAccount.mutate({
      name: name.trim(),
      type,
      currency: currency.toUpperCase(),
      initial_balance: Number(initialBalance),
      color,
    });
  };

  const missingRates = summaryQuery.data?.unconverted_currencies ?? [];
  const total = summaryQuery.data
    ? formatCurrency(summaryQuery.data.net_worth, user?.base_currency ?? "EUR")
    : "—";

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.accounts.title}
        description={t.accounts.description}
        action={
          <button className={primaryButtonClass} onClick={openForm}>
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
      ) : !accountsQuery.data?.length ? (
        <EmptyState
          icon={Landmark}
          title={t.accounts.emptyTitle}
          description={t.accounts.emptyDescription}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {accountsQuery.data.map((account) => (
            <li key={account.id}>
              <AccountNote
                accountId={account.id}
                color={account.color}
                title={account.name}
                amount={formatCurrency(account.current_balance, account.currency)}
                linked
                size="medium"
                action={
                  <button
                    type="button"
                    title={t.accounts.archive}
                    aria-label={t.accounts.archiveNamed(account.name)}
                    disabled={archiveAccount.isPending}
                    onClick={() => askArchive(account)}
                    className="flex h-11 w-11 items-center justify-center rounded-md outline-current transition-colors hover:bg-current/15"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                }
              >
                {t.accountTypes[account.type]}
              </AccountNote>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t.accounts.addTitle}
        description={t.accounts.addDescription}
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
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                {ACCOUNT_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {currencyLabel(code)}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.accounts.initialBalance} htmlFor="initial-balance">
              <TextInput
                id="initial-balance"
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
            message={createAccount.isError ? errorMessage(createAccount.error) : null}
          />
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={createAccount.isPending}>
              {createAccount.isPending ? t.common.saving : t.accounts.create}
            </button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
