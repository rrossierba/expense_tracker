"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pause, Play, Plus, Repeat, SkipForward, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { MOVEMENT_KEYS } from "../../lib/transactions";
import { dueOccurrences } from "../../lib/recurrence";
import { todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type {
  RecurrenceFrequency,
  RecurringTransaction,
  RecurringTransactionCreatePayload,
  TransactionType,
} from "../../types/transaction";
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

// Queries that change when a recurring item changes or creates a transaction
const CHANGED_KEYS = [["recurring"], ...MOVEMENT_KEYS];

/**
 * Recurring transactions: create them, confirm or skip the due occurrences,
 * pause and delete them.
 */
export default function RecurringPage() {
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, formatDate } = useI18n();
  const queryClient = useQueryClient();
  const typeLabels: Record<TransactionType, string> = {
    ...t.transactionTypes,
    EXPENSE: t.recurring.expense,
  };
  const { confirm, confirmDialog } = useConfirm();
  const today = todayIn(user?.timezone);

  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TransactionType>("EXPENSE");
  const [accountId, setAccountId] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [frequency, setFrequency] = useState<RecurrenceFrequency>("MONTHLY");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [payee, setPayee] = useState("");
  const [description, setDescription] = useState("");
  const [autoCreate, setAutoCreate] = useState(true);

  const recurringQuery = useQuery<RecurringTransaction[]>({
    queryKey: ["recurring"],
    queryFn: () => api.get<RecurringTransaction[]>("/recurring-transactions"),
  });
  const accountsQuery = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });

  const accountsById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((account) => [account.id, account])),
    [accountsQuery.data]
  );
  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category])),
    [categoriesQuery.data]
  );

  const refresh = () =>
    Promise.all(CHANGED_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const createItem = useMutation({
    mutationFn: (payload: RecurringTransactionCreatePayload) =>
      api.post<RecurringTransaction>("/recurring-transactions", payload),
    onSuccess: async () => {
      await refresh();
      setOpen(false);
    },
  });
  const confirmItem = useMutation({
    mutationFn: (id: string) => api.post(`/recurring-transactions/${id}/confirm`),
    onSuccess: refresh,
  });
  const skipItem = useMutation({
    mutationFn: (id: string) => api.post(`/recurring-transactions/${id}/skip`),
    onSuccess: refresh,
  });
  const toggleItem = useMutation({
    mutationFn: (item: RecurringTransaction) =>
      api.patch(`/recurring-transactions/${item.id}`, { is_active: !item.is_active }),
    onSuccess: refresh,
  });
  const deleteItem = useMutation({
    mutationFn: (id: string) => api.delete(`/recurring-transactions/${id}`),
    onSuccess: refresh,
  });

  const sourceCurrency = accountsById.get(accountId)?.currency;
  const destinationCurrency = accountsById.get(destinationAccountId)?.currency;
  const needsExchangeRate =
    type === "TRANSFER" &&
    !!sourceCurrency &&
    !!destinationCurrency &&
    sourceCurrency !== destinationCurrency;
  const availableCategories = (categoriesQuery.data ?? []).filter(
    (category) => category.type === (type === "INCOME" ? "INCOME" : "EXPENSE")
  );

  const openForm = () => {
    setType("EXPENSE");
    setAccountId(accountsQuery.data?.[0]?.id ?? "");
    setDestinationAccountId("");
    setCategoryId("");
    setAmount("");
    setExchangeRate("1");
    setFrequency("MONTHLY");
    setStartDate(today);
    setEndDate("");
    setPayee("");
    setDescription("");
    setAutoCreate(true);
    createItem.reset();
    setOpen(true);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const payload: RecurringTransactionCreatePayload = {
      type,
      account_id: accountId,
      destination_account_id: type === "TRANSFER" ? destinationAccountId : null,
      category_id: type === "TRANSFER" || !categoryId ? null : categoryId,
      amount: Number(amount),
      exchange_rate: needsExchangeRate ? Number(exchangeRate) : 1,
      frequency,
      start_date: startDate,
      end_date: endDate || null,
      payee: payee.trim() || null,
      description: description.trim() || null,
      auto_create: autoCreate,
    };
    // An automatic item that starts in the past records its past occurrences too
    if (!autoCreate || startDate >= today) {
      createItem.mutate(payload);
      return;
    }
    const count = dueOccurrences(
      { start: startDate, next: startDate, end: endDate || null, frequency },
      today
    );
    confirm({
      title: t.recurring.backlogTitle,
      message: t.recurring.backlogMessage(count),
      confirmLabel: t.recurring.save,
      onConfirm: () => createItem.mutateAsync(payload),
    });
  };

  const itemLabel = (item: RecurringTransaction) =>
    item.payee ||
    item.description ||
    categoriesById.get(item.category_id ?? "")?.name ||
    typeLabels[item.type];

  const handleToggle = (item: RecurringTransaction) => {
    if (item.is_active || !item.auto_create || item.next_execution_date >= today) {
      toggleItem.mutate(item);
      return;
    }
    const count = dueOccurrences(
      {
        start: item.start_date,
        next: item.next_execution_date,
        end: item.end_date ?? null,
        frequency: item.frequency,
      },
      today
    );
    confirm({
      title: t.recurring.resumeTitle,
      message: t.recurring.resumeMessage(
        itemLabel(item),
        formatDate(item.next_execution_date),
        count
      ),
      confirmLabel: t.recurring.resume,
      onConfirm: () => toggleItem.mutateAsync(item),
    });
  };
  const askSkip = (item: RecurringTransaction) =>
    confirm({
      title: t.recurring.skipTitle,
      message: t.recurring.skipMessage(itemLabel(item), formatDate(item.next_execution_date)),
      confirmLabel: t.recurring.skipConfirm,
      danger: true,
      onConfirm: () => skipItem.mutateAsync(item.id),
    });
  const askDelete = (item: RecurringTransaction) =>
    confirm({
      title: t.recurring.deleteTitle,
      message: t.recurring.deleteMessage(itemLabel(item)),
      confirmLabel: t.recurring.deleteConfirm,
      danger: true,
      onConfirm: () => deleteItem.mutateAsync(item.id),
    });

  const items = recurringQuery.data ?? [];
  const actionError = [confirmItem, skipItem, toggleItem, deleteItem].find((m) => m.error)?.error;

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.recurring.title}
        description={t.recurring.description}
        action={
          <button className={primaryButtonClass} onClick={openForm}>
            <Plus className="h-4 w-4" />
            {t.recurring.newItem}
          </button>
        }
      />

      <FormError message={actionError ? errorMessage(actionError) : null} />

      {recurringQuery.isLoading ? (
        <LoadingState />
      ) : recurringQuery.error ? (
        <ErrorState message={errorMessage(recurringQuery.error)} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title={t.recurring.emptyTitle}
          description={t.recurring.emptyDescription}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead className="border-b border-line text-left text-muted">
              <tr>
                <th className="py-2 pr-5 font-normal">{t.recurring.transaction}</th>
                <th className="py-2 pr-5 font-normal">{t.recurring.frequency}</th>
                <th className="py-2 pr-5 font-normal">{t.recurring.nextDate}</th>
                <th className="py-2 pr-5 font-normal">{t.recurring.mode}</th>
                <th className="py-2 pr-5 font-normal text-right">{t.common.amount}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((item) => {
                const account = accountsById.get(item.account_id);
                const isDue = item.is_active && item.next_execution_date <= today;
                // No occurrences left before the end date: it cannot be resumed
                const isFinished =
                  !item.is_active && !!item.end_date && item.next_execution_date > item.end_date;
                const label = itemLabel(item);
                return (
                  <tr key={item.id} className={item.is_active ? "" : "opacity-50"}>
                    <td className="py-3 pr-5">
                      <p className="font-semibold text-ink">{label}</p>
                      <p className="text-sm text-muted">
                        {typeLabels[item.type]} · {account?.name ?? t.common.unknownAccount}
                      </p>
                    </td>
                    <td className="py-3 pr-5 text-muted">{t.recurring.frequencies[item.frequency]}</td>
                    <td className="py-3 pr-5 text-muted">
                      {item.is_active
                        ? formatDate(item.next_execution_date)
                        : isFinished
                          ? t.recurring.finished
                          : t.recurring.paused}
                      {isDue && !item.auto_create && (
                        <span className="ml-2 whitespace-nowrap rounded-xs bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">
                          {t.recurring.toConfirm}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-5 text-muted">
                      {item.auto_create ? t.recurring.automatic : t.recurring.withConfirmation}
                    </td>
                    <td className="py-3 pr-5 whitespace-nowrap text-right font-semibold tabular-nums">
                      {formatCurrency(item.amount, account?.currency ?? user?.base_currency ?? "EUR")}
                    </td>
                    <td className="py-3">
                      <div className="flex justify-end gap-1">
                        {isDue && !item.auto_create && (
                          <>
                            <button
                              title={t.recurring.confirm}
                              onClick={() => confirmItem.mutate(item.id)}
                              className="flex h-11 w-11 items-center justify-center rounded-md text-action transition-colors hover:bg-action/10"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              title={t.recurring.skip}
                              onClick={() => askSkip(item)}
                              className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel"
                            >
                              <SkipForward className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        {!isFinished && (
                          <button
                            title={item.is_active ? t.recurring.pause : t.recurring.resume}
                            onClick={() => handleToggle(item)}
                            className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel"
                          >
                            {item.is_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                          </button>
                        )}
                        <button
                          title={t.common.delete}
                          onClick={() => askDelete(item)}
                          className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        title={t.recurring.formTitle}
        description={t.recurring.formDescription}
        onClose={() => setOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(Object.entries(typeLabels) as [TransactionType, string][]).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setType(value)}
                className={type === value ? primaryButtonClass : secondaryButtonClass}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.common.account} htmlFor="recurring-account">
              <SelectInput
                id="recurring-account"
                required
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                <option value="">{t.transactionForm.selectAccount}</option>
                {(accountsQuery.data ?? []).map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.currency})
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={t.common.amount} htmlFor="recurring-amount">
              <TextInput
                id="recurring-amount"
                required
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
          </div>
          {type === "TRANSFER" ? (
            <Field label={t.transactionForm.destination} htmlFor="recurring-destination">
              <SelectInput
                id="recurring-destination"
                required
                value={destinationAccountId}
                onChange={(event) => setDestinationAccountId(event.target.value)}
              >
                <option value="">{t.transactionForm.selectAccount}</option>
                {(accountsQuery.data ?? [])
                  .filter((account) => account.id !== accountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.currency})
                    </option>
                  ))}
              </SelectInput>
            </Field>
          ) : (
            <Field label={t.common.category} htmlFor="recurring-category">
              <SelectInput
                id="recurring-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">{t.common.uncategorized}</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          {needsExchangeRate && (
            <Field
              label={t.transactionForm.exchangeRate(sourceCurrency, destinationCurrency)}
              htmlFor="recurring-exchange-rate"
            >
              <TextInput
                id="recurring-exchange-rate"
                required
                type="number"
                inputMode="decimal"
                min="0.0000000001"
                step="0.0000000001"
                value={exchangeRate}
                onChange={(event) => setExchangeRate(event.target.value)}
              />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t.recurring.frequency} htmlFor="recurring-frequency">
              <SelectInput
                id="recurring-frequency"
                value={frequency}
                onChange={(event) => setFrequency(event.target.value as RecurrenceFrequency)}
              >
                {(Object.entries(t.recurring.frequencies) as [RecurrenceFrequency, string][]).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </SelectInput>
            </Field>
            <Field label={t.recurring.from} htmlFor="recurring-start">
              <TextInput
                id="recurring-start"
                required
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </Field>
            <Field label={t.recurring.until} htmlFor="recurring-end">
              <TextInput
                id="recurring-end"
                type="date"
                min={startDate}
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={type === "INCOME" ? t.transactionForm.payer : t.transactionForm.payee}
              htmlFor="recurring-payee"
            >
              <TextInput
                id="recurring-payee"
                maxLength={150}
                value={payee}
                onChange={(event) => setPayee(event.target.value)}
                placeholder={
                  type === "INCOME"
                    ? t.transactionForm.payerPlaceholder
                    : t.recurring.payeePlaceholder
                }
              />
            </Field>
            <Field label={t.recurring.note} htmlFor="recurring-description">
              <TextInput
                id="recurring-description"
                maxLength={1000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={t.transactionForm.optionalDetail}
              />
            </Field>
          </div>
          <label className="flex items-start gap-3 rounded-md bg-panel p-3 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-action"
              checked={autoCreate}
              onChange={(event) => setAutoCreate(event.target.checked)}
            />
            <span>
              <span className="font-semibold">{t.recurring.autoCreate}</span>
              <span className="block text-xs text-muted">
                {t.recurring.autoCreateHint}
              </span>
            </span>
          </label>
          <FormError message={createItem.error ? errorMessage(createItem.error) : null} />
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={createItem.isPending}>
              {t.recurring.save}
            </button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
