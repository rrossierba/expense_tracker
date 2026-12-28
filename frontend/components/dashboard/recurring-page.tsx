"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pause, Play, Plus, Repeat, SkipForward, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { MOVEMENT_KEYS } from "../../lib/transactions";
import { dueOccurrences } from "../../lib/recurrence";
import { formatCurrency, formatDate, todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type {
  RecurrenceFrequency,
  RecurringTransaction,
  RecurringTransactionCreatePayload,
  TransactionType,
} from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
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

const frequencyLabels: Record<RecurrenceFrequency, string> = {
  DAILY: "Ogni giorno",
  WEEKLY: "Ogni settimana",
  MONTHLY: "Ogni mese",
  YEARLY: "Ogni anno",
};

const typeLabels: Record<TransactionType, string> = {
  EXPENSE: "Spesa",
  INCOME: "Entrata",
  TRANSFER: "Trasferimento",
};

// Queries that change when a recurring item changes or creates a transaction
const CHANGED_KEYS = [["recurring"], ...MOVEMENT_KEYS];

/** Message to show for a failed request. */
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

/** Tells how many past-due movements an automatic item is about to create. */
function createdMessage(count: number) {
  return count === 1
    ? "entro un'ora verrà registrato 1 movimento."
    : `entro un'ora inizierà la registrazione di ${count} movimenti.`;
}

/**
 * Recurring transactions: create them, confirm or skip the due occurrences,
 * pause and delete them.
 */
export default function RecurringPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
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
      title: "Registrare anche gli arretrati?",
      message: `La data di inizio è passata: ${createdMessage(count)}`,
      confirmLabel: "Salva ricorrenza",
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
      title: "Riattivare la ricorrenza?",
      message: `“${itemLabel(item)}” ha scadenze arretrate dal ${formatDate(item.next_execution_date)}: ${createdMessage(count)}`,
      confirmLabel: "Riattiva",
      onConfirm: () => toggleItem.mutateAsync(item),
    });
  };
  const askSkip = (item: RecurringTransaction) =>
    confirm({
      title: "Saltare la scadenza?",
      message: `“${itemLabel(item)}” del ${formatDate(item.next_execution_date)} non verrà registrato e si passerà alla scadenza successiva. Dall'app non si può tornare indietro.`,
      confirmLabel: "Salta scadenza",
      danger: true,
      onConfirm: () => skipItem.mutateAsync(item.id),
    });
  const askDelete = (item: RecurringTransaction) =>
    confirm({
      title: "Eliminare la ricorrenza?",
      message: `“${itemLabel(item)}” verrà eliminata definitivamente e non creerà altri movimenti. Quelli già registrati restano.`,
      confirmLabel: "Elimina ricorrenza",
      danger: true,
      onConfirm: () => deleteItem.mutateAsync(item.id),
    });

  const items = recurringQuery.data ?? [];
  const actionError = [confirmItem, skipItem, toggleItem, deleteItem].find((m) => m.error)?.error;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Movimenti ricorrenti"
        description="Stipendio, affitto, abbonamenti: alla scadenza il movimento viene creato in automatico oppure aspetta la tua conferma."
        action={
          <button className={primaryButtonClass} onClick={openForm}>
            <Plus className="h-4 w-4" />
            Nuova ricorrenza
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
          title="Nessun movimento ricorrente"
          description="Aggiungi le entrate e le spese che si ripetono, come stipendio, affitto o abbonamenti."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-xs">
          <table className="w-full text-sm">
            <thead className="bg-panel text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3">Movimento</th>
                <th className="px-5 py-3">Frequenza</th>
                <th className="px-5 py-3">Prossima data</th>
                <th className="px-5 py-3">Modalità</th>
                <th className="px-5 py-3 text-right">Importo</th>
                <th className="px-3 py-3" />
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
                    <td className="px-5 py-4">
                      <p className="font-semibold text-ink">{label}</p>
                      <p className="text-xs text-muted">
                        {typeLabels[item.type]} · {account?.name ?? "Conto non disponibile"}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-muted">{frequencyLabels[item.frequency]}</td>
                    <td className="px-5 py-4 text-muted">
                      {item.is_active
                        ? formatDate(item.next_execution_date)
                        : isFinished
                          ? "Conclusa"
                          : "In pausa"}
                      {isDue && !item.auto_create && (
                        <span className="ml-2 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">
                          Da confermare
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-muted">
                      {item.auto_create ? "Automatica" : "Con conferma"}
                    </td>
                    <td className="px-5 py-4 text-right font-bold text-ink">
                      {formatCurrency(item.amount, account?.currency ?? user?.base_currency ?? "EUR")}
                    </td>
                    <td className="px-3 py-4">
                      <div className="flex justify-end gap-1">
                        {isDue && !item.auto_create && (
                          <>
                            <button
                              title="Conferma e registra il movimento"
                              onClick={() => confirmItem.mutate(item.id)}
                              className="rounded-lg p-2 text-action transition hover:bg-action/10"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              title="Salta questa scadenza"
                              onClick={() => askSkip(item)}
                              className="rounded-lg p-2 text-muted transition hover:bg-panel"
                            >
                              <SkipForward className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        {!isFinished && (
                          <button
                            title={item.is_active ? "Metti in pausa" : "Riattiva"}
                            onClick={() => handleToggle(item)}
                            className="rounded-lg p-2 text-muted transition hover:bg-panel"
                          >
                            {item.is_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                          </button>
                        )}
                        <button
                          title="Elimina"
                          onClick={() => askDelete(item)}
                          className="rounded-lg p-2 text-muted transition hover:bg-danger/10 hover:text-danger"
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
        title="Nuovo movimento ricorrente"
        description="Il primo movimento cade nella data di inizio, poi si ripete con la frequenza scelta."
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
            <Field label="Conto" htmlFor="recurring-account">
              <SelectInput
                id="recurring-account"
                required
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                <option value="">Seleziona il conto</option>
                {(accountsQuery.data ?? []).map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.currency})
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Importo" htmlFor="recurring-amount">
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
            <Field label="Conto di destinazione" htmlFor="recurring-destination">
              <SelectInput
                id="recurring-destination"
                required
                value={destinationAccountId}
                onChange={(event) => setDestinationAccountId(event.target.value)}
              >
                <option value="">Seleziona il conto</option>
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
            <Field label="Categoria" htmlFor="recurring-category">
              <SelectInput
                id="recurring-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Senza categoria</option>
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
              label={`Tasso di cambio (1 ${sourceCurrency} = ? ${destinationCurrency})`}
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
            <Field label="Frequenza" htmlFor="recurring-frequency">
              <SelectInput
                id="recurring-frequency"
                value={frequency}
                onChange={(event) => setFrequency(event.target.value as RecurrenceFrequency)}
              >
                {(Object.entries(frequencyLabels) as [RecurrenceFrequency, string][]).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </SelectInput>
            </Field>
            <Field label="Dal" htmlFor="recurring-start">
              <TextInput
                id="recurring-start"
                required
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </Field>
            <Field label="Fino al (facoltativo)" htmlFor="recurring-end">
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
            <Field label={type === "INCOME" ? "Provenienza" : "Esercente"} htmlFor="recurring-payee">
              <TextInput
                id="recurring-payee"
                maxLength={150}
                value={payee}
                onChange={(event) => setPayee(event.target.value)}
                placeholder={type === "INCOME" ? "Es. Datore di lavoro" : "Es. Affitto"}
              />
            </Field>
            <Field label="Descrizione" htmlFor="recurring-description">
              <TextInput
                id="recurring-description"
                maxLength={1000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Dettaglio facoltativo"
              />
            </Field>
          </div>
          <label className="flex items-start gap-3 rounded-xl bg-panel p-3 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-action"
              checked={autoCreate}
              onChange={(event) => setAutoCreate(event.target.checked)}
            />
            <span>
              <span className="font-semibold">Registra in automatico alla scadenza</span>
              <span className="block text-xs text-muted">
                Se non è selezionato, il movimento resta da confermare o saltare in questa pagina.
              </span>
            </span>
          </label>
          <FormError message={createItem.error ? errorMessage(createItem.error) : null} />
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setOpen(false)}>
              Annulla
            </button>
            <button type="submit" className={primaryButtonClass} disabled={createItem.isPending}>
              Salva ricorrenza
            </button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
