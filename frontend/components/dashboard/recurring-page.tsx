"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pause, Pencil, Play, Plus, Repeat, SkipForward, Trash2 } from "lucide-react";
import {
  allAccountsQuery,
  latestTransactionQuery,
  selectableAccounts,
  startingAccountId,
} from "../../lib/accounts";
import { ApiClientError, api } from "../../lib/api-client";
import { allCategoriesQuery, selectableCategories } from "../../lib/categories";
import { useKnownRate } from "../../lib/exchange-rates";
import { MOVEMENT_KEYS } from "../../lib/transactions";
import { dueOccurrences, toConfirm } from "../../lib/recurrence";
import { cn, todayIn } from "../../lib/utils";
import type {
  OccurrencePayload,
  RecurrenceFrequency,
  RecurringTransaction,
  RecurringTransactionCreatePayload,
  RecurringTransactionUpdatePayload,
  TransactionType,
} from "../../types/transaction";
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
import { OccurrenceDialog } from "./occurrence-dialog";

// Queries that change when a recurring item changes or creates a transaction
const CHANGED_KEYS = [["recurring"], ...MOVEMENT_KEYS];

/** No occurrences left before the end date: it cannot be resumed as it is. */
function isFinished(item: RecurringTransaction): boolean {
  return !item.is_active && !!item.end_date && item.next_execution_date > item.end_date;
}

/**
 * Recurring transactions: create and edit them, confirm or skip the due
 * occurrences, pause and delete them.
 */
export default function RecurringPage() {
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, formatDate } = useI18n();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const notify = useNotify();
  const today = todayIn(user?.timezone);

  const [open, setOpen] = useState(false);
  // Item in the form, or null for a new one
  const [editing, setEditing] = useState<RecurringTransaction | null>(null);
  // Item whose due occurrence is being recorded
  const [confirming, setConfirming] = useState<RecurringTransaction | null>(null);
  const [type, setType] = useState<TransactionType>("EXPENSE");
  const [accountId, setAccountId] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  // Null until there is a rate typed or saved: the known one is then suggested
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>("MONTHLY");
  // Start date of a new item, next date of an existing one
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [payee, setPayee] = useState("");
  const [description, setDescription] = useState("");
  const [autoCreate, setAutoCreate] = useState(true);

  const recurringQuery = useQuery<RecurringTransaction[]>({
    queryKey: ["recurring"],
    queryFn: () => api.get<RecurringTransaction[]>("/recurring-transactions"),
  });
  const accountsQuery = useQuery(allAccountsQuery);
  const latestQuery = useQuery(latestTransactionQuery);
  const categoriesQuery = useQuery(allCategoriesQuery);

  const accountsById = useMemo(
    () => new Map((accountsQuery.data ?? []).map((account) => [account.id, account])),
    [accountsQuery.data]
  );
  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category])),
    [categoriesQuery.data]
  );

  /** Refresh the lists, then say what was done. */
  const refreshAndNotify = (notice: string) => async () => {
    await refresh();
    notify(notice);
  };
  const refresh = () =>
    Promise.all(CHANGED_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const closeForm = async () => {
    await refresh();
    setOpen(false);
    notify(t.notices.recurringSaved);
  };
  const createItem = useMutation({
    mutationFn: (payload: RecurringTransactionCreatePayload) =>
      api.post<RecurringTransaction>("/recurring-transactions", payload),
    onSuccess: closeForm,
  });
  const updateItem = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: RecurringTransactionUpdatePayload }) =>
      api.patch<RecurringTransaction>(`/recurring-transactions/${id}`, changes),
    onSuccess: closeForm,
  });
  const saveItem = editing ? updateItem : createItem;
  // Handled or moved elsewhere in the meantime: show the current one
  const refreshIfChanged = async (error: Error) => {
    if (error instanceof ApiClientError && error.status === 409) await refresh();
  };
  const skipItem = useMutation({
    mutationFn: (item: RecurringTransaction) => {
      // The date tells the backend which occurrence the user was looking at
      const payload: OccurrencePayload = { due_date: item.next_execution_date };
      return api.post(`/recurring-transactions/${item.id}/skip`, payload);
    },
    onSuccess: refreshAndNotify(t.notices.occurrenceSkipped),
    onError: refreshIfChanged,
  });
  const toggleItem = useMutation({
    mutationFn: (item: RecurringTransaction) =>
      api.patch(`/recurring-transactions/${item.id}`, { is_active: !item.is_active }),
    onSuccess: async (_, item) => {
      await refresh();
      notify(item.is_active ? t.notices.recurringPaused : t.notices.recurringResumed);
    },
  });
  const deleteItem = useMutation({
    mutationFn: (id: string) => api.delete(`/recurring-transactions/${id}`),
    onSuccess: refreshAndNotify(t.notices.recurringDeleted),
  });

  const sourceCurrency = accountsById.get(accountId)?.currency;
  const destinationCurrency = accountsById.get(destinationAccountId)?.currency;
  const needsExchangeRate =
    type === "TRANSFER" &&
    !!sourceCurrency &&
    !!destinationCurrency &&
    sourceCurrency !== destinationCurrency;
  const knownRate = useKnownRate(
    open && needsExchangeRate && typedRate === null ? sourceCurrency : undefined,
    destinationCurrency,
    today
  );
  const exchangeRate = typedRate ?? (knownRate ? String(Number(knownRate.rate)) : "");
  const availableAccounts = selectableAccounts(accountsQuery.data ?? [], editing);
  const availableCategories = selectableCategories(
    categoriesQuery.data ?? [],
    type === "INCOME" ? "INCOME" : "EXPENSE",
    editing?.category_id
  );

  const openForm = (item: RecurringTransaction | null) => {
    setEditing(item);
    setType(item?.type ?? "EXPENSE");
    setAccountId(item?.account_id ?? startingAccountId(accountsQuery.data ?? [], latestQuery.data) ?? "");
    setDestinationAccountId(item?.destination_account_id ?? "");
    setCategoryId(item?.category_id ?? "");
    setAmount(item ? String(item.amount) : "");
    setTypedRate(
      item?.type === "TRANSFER" &&
        accountsById.get(item.account_id)?.currency !==
          accountsById.get(item.destination_account_id ?? "")?.currency
        ? String(Number(item.exchange_rate)) // Number() drops the trailing zeros
        : null
    );
    setFrequency(item?.frequency ?? "MONTHLY");
    setStartDate(item?.next_execution_date ?? today);
    setEndDate(item?.end_date ?? "");
    setPayee(item?.payee ?? "");
    setDescription(item?.description ?? "");
    setAutoCreate(item?.auto_create ?? true);
    createItem.reset();
    updateItem.reset();
    setOpen(true);
  };

  // A new date or frequency restarts the occurrences from the next date
  const rescheduled =
    !!editing &&
    (startDate !== editing.next_execution_date || frequency !== editing.frequency);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const values = {
      type,
      account_id: accountId,
      destination_account_id: type === "TRANSFER" ? destinationAccountId : null,
      category_id: type === "TRANSFER" || !categoryId ? null : categoryId,
      amount: Number(amount),
      exchange_rate: needsExchangeRate ? Number(exchangeRate) : 1,
      frequency,
      end_date: endDate || null,
      payee: payee.trim() || null,
      description: description.trim() || null,
      auto_create: autoCreate,
    };
    if (editing) {
      submitChanges(editing, { ...values, next_execution_date: startDate });
      return;
    }
    const payload: RecurringTransactionCreatePayload = { ...values, start_date: startDate };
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

  const submitChanges = (
    item: RecurringTransaction,
    values: RecurringTransactionUpdatePayload
  ) => {
    // Only what the user changed: the hourly job may have moved the next date
    // since the form was opened
    const before: RecurringTransactionUpdatePayload = {
      ...item,
      amount: Number(item.amount),
      exchange_rate: Number(item.exchange_rate),
    };
    const changes = Object.fromEntries(
      Object.entries(values).filter(
        ([key, value]) => value !== (before[key as keyof typeof before] ?? null)
      )
    ) as RecurringTransactionUpdatePayload;
    if (Object.keys(changes).length === 0) {
      setOpen(false);
      return;
    }

    // A finished item with occurrences left again starts over; a paused one stays paused
    const hasOccurrences = !endDate || startDate <= endDate;
    if (isFinished(item) && hasOccurrences) changes.is_active = true;

    // Past occurrences that an automatic item records right away
    const active = (item.is_active || !!changes.is_active) && hasOccurrences;
    const pastBefore =
      item.is_active && item.auto_create
        ? dueOccurrences(
            {
              start: item.start_date,
              next: item.next_execution_date,
              end: item.end_date ?? null,
              frequency: item.frequency,
            },
            today
          )
        : 0;
    const pastAfter =
      active && autoCreate
        ? dueOccurrences(
            {
              start: rescheduled ? startDate : item.start_date,
              next: startDate,
              end: endDate || null,
              frequency,
            },
            today
          )
        : 0;
    if (startDate >= today || pastAfter <= pastBefore) {
      updateItem.mutate({ id: item.id, changes });
      return;
    }
    confirm({
      title: t.recurring.backlogTitle,
      message: t.recurring.resumeMessage(itemLabel(item), formatDate(startDate), pastAfter),
      confirmLabel: t.common.save,
      onConfirm: () => updateItem.mutateAsync({ id: item.id, changes }),
    });
  };

  const itemLabel = (item: RecurringTransaction) =>
    item.payee ||
    item.description ||
    categoriesById.get(item.category_id ?? "")?.name ||
    t.transactionTypes[item.type];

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
      onConfirm: () => skipItem.mutateAsync(item),
    });
  const askDelete = (item: RecurringTransaction) =>
    confirm({
      title: t.recurring.deleteTitle,
      message: t.recurring.deleteMessage(itemLabel(item)),
      confirmLabel: t.recurring.deleteConfirm,
      danger: true,
      onConfirm: () => deleteItem.mutateAsync(item.id),
    });

  /** Due, and waiting for the user to confirm or skip it. */
  const needsConfirmation = (item: RecurringTransaction) => toConfirm(item, today) > 0;
  const nextDateText = (item: RecurringTransaction) => {
    if (item.is_active) return formatDate(item.next_execution_date);
    return isFinished(item) ? t.recurring.finished : t.recurring.paused;
  };
  const amountText = (item: RecurringTransaction) =>
    formatCurrency(item.amount, accountsById.get(item.account_id)?.currency);
  const toConfirmBadge = (item: RecurringTransaction) => (
    <span className="whitespace-nowrap rounded-xs bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">
      {t.recurring.toConfirm(toConfirm(item, today))}
    </span>
  );
  const renderActions = (item: RecurringTransaction) => (
    <div className="flex justify-end gap-1">
      {needsConfirmation(item) && (
        <>
          <button
            title={t.recurring.confirm}
            disabled={skipItem.isPending}
            onClick={() => setConfirming(item)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-action transition-colors enabled:hover:bg-action/10 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
          </button>
          <button
            title={t.recurring.skip}
            disabled={skipItem.isPending}
            onClick={() => askSkip(item)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors enabled:hover:bg-panel disabled:opacity-50"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </>
      )}
      {!isFinished(item) && (
        <button
          title={item.is_active ? t.recurring.pause : t.recurring.resume}
          onClick={() => handleToggle(item)}
          className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel"
        >
          {item.is_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
      )}
      <button
        title={t.recurring.edit}
        onClick={() => openForm(item)}
        className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel"
      >
        <Pencil className="h-4 w-4" />
      </button>
      <button
        title={t.common.delete}
        onClick={() => askDelete(item)}
        className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const items = recurringQuery.data ?? [];
  const actionError = [skipItem, toggleItem, deleteItem].find((m) => m.error)?.error;

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.recurring.title}
        description={t.recurring.description}
        action={
          <button className={primaryButtonClass} onClick={() => openForm(null)}>
            <Plus className="h-4 w-4" />
            {t.recurring.newItem}
          </button>
        }
      />

      <FormError message={actionError ? errorMessage(actionError) : null} />

      {recurringQuery.isLoading || accountsQuery.isPending ? (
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
        <>
          {/* The columns do not fit on narrow screens: one block for each item */}
          <ul className="divide-y divide-line border-y border-line text-[15px] xl:hidden">
            {items.map((item) => (
              <li key={item.id} className={cn("py-3", !item.is_active && "text-muted")}>
                <div className="flex items-baseline justify-between gap-4">
                  <p className="min-w-0 font-semibold wrap-anywhere">{itemLabel(item)}</p>
                  <p className="shrink-0 font-semibold tabular-nums">{amountText(item)}</p>
                </div>
                <p className="text-sm text-muted wrap-anywhere">
                  {t.transactionTypes[item.type]} ·{" "}
                  {accountsById.get(item.account_id)?.name ?? t.common.unknownAccount}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                  <div className="text-sm text-muted">
                    <p>
                      {t.recurring.frequencies[item.frequency]} · {nextDateText(item)}
                    </p>
                    <p>
                      {needsConfirmation(item)
                        ? toConfirmBadge(item)
                        : item.auto_create
                          ? t.recurring.automatic
                          : t.recurring.withConfirmation}
                    </p>
                  </div>
                  <div className="-mr-3.5 ml-auto">{renderActions(item)}</div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto xl:block">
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
                  return (
                    <tr key={item.id} className={item.is_active ? "" : "text-muted"}>
                      <td className="py-3 pr-5">
                        <p className="font-semibold">{itemLabel(item)}</p>
                        <p className="text-sm text-muted">
                          {t.transactionTypes[item.type]} · {account?.name ?? t.common.unknownAccount}
                        </p>
                      </td>
                      <td className="py-3 pr-5 text-muted">{t.recurring.frequencies[item.frequency]}</td>
                      <td className="py-3 pr-5 text-muted">
                        {nextDateText(item)}
                        {needsConfirmation(item) && <span className="ml-2">{toConfirmBadge(item)}</span>}
                      </td>
                      <td className="py-3 pr-5 text-muted">
                        {item.auto_create ? t.recurring.automatic : t.recurring.withConfirmation}
                      </td>
                      <td className="py-3 pr-5 whitespace-nowrap text-right font-semibold tabular-nums">
                        {amountText(item)}
                      </td>
                      <td className="py-3">{renderActions(item)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal
        open={open}
        title={editing ? t.recurring.editTitle : t.recurring.formTitle}
        description={editing ? t.recurring.editDescription : t.recurring.formDescription}
        onClose={() => setOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex gap-2">
            {(Object.entries(t.transactionTypes) as [TransactionType, string][]).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  if (value === type) return;
                  setType(value);
                  setCategoryId("");
                }}
                aria-pressed={type === value}
                className={cn(
                  type === value ? primaryButtonClass : secondaryButtonClass,
                  // As wide as its label, or the longest would not fit on narrow phones
                  "flex-auto px-2! text-sm!"
                )}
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
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setTypedRate(null);
                }}
              >
                <option value="">{t.transactionForm.selectAccount}</option>
                {availableAccounts.map((account) => (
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
                onChange={(event) => {
                  setDestinationAccountId(event.target.value);
                  setTypedRate(null);
                }}
              >
                <option value="">{t.transactionForm.selectAccount}</option>
                {availableAccounts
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
                    {category.is_archived
                      ? t.categories.archivedName(category.name)
                      : category.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          {needsExchangeRate && (
            <Field
              label={t.transactionForm.exchangeRate(sourceCurrency, destinationCurrency)}
              htmlFor="recurring-exchange-rate"
              hint={
                knownRate?.rate_date
                  ? t.transactionForm.suggestedRate(
                      knownRate.source === "MANUAL" ? t.settings.manual : t.settings.ecb,
                      formatDate(knownRate.rate_date)
                    )
                  : undefined
              }
            >
              <TextInput
                id="recurring-exchange-rate"
                required
                type="number"
                inputMode="decimal"
                min="0.0000000001"
                step="0.0000000001"
                value={exchangeRate}
                onChange={(event) => setTypedRate(event.target.value)}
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
            <Field label={editing ? t.recurring.nextDate : t.recurring.from} htmlFor="recurring-start">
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
                // An existing item can end before its next date: it is then finished
                min={!editing || rescheduled ? startDate : undefined}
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
          <FormError message={saveItem.error ? errorMessage(saveItem.error) : null} />
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={saveItem.isPending}>
              {editing ? t.common.save : t.recurring.save}
            </button>
          </div>
        </form>
      </Modal>

      {confirming && (
        <OccurrenceDialog
          item={confirming}
          name={itemLabel(confirming)}
          currency={accountsById.get(confirming.account_id)?.currency}
          onClose={() => setConfirming(null)}
          onConfirmed={async () => {
            await refresh();
            setConfirming(null);
            notify(t.notices.occurrenceConfirmed);
          }}
          onError={refreshIfChanged}
        />
      )}

      {confirmDialog}
    </div>
  );
}
