"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleDollarSign, Plus, Target, Trash2, Wallet } from "lucide-react";
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import { formatCurrency } from "../../lib/utils";
import type { Budget, BudgetCreatePayload, BudgetPeriod, SavingsGoal, SavingsGoalCreatePayload } from "../../types/budget";
import type { Category } from "../../types/category";
import { useAuth } from "../providers/auth-provider";
import { PageHeader } from "../shared/page-header";
import { Modal } from "../shared/modal";
import { useConfirm } from "../shared/use-confirm";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { Field, FormError, SelectInput, TextInput, primaryButtonClass, secondaryButtonClass } from "../shared/form-controls";

/** Message to show for a failed request. */
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

/**
 * Budgets with the spending of their current period, and savings goals with
 * deposits and withdrawals.
 */
export default function BudgetsPage() {
  const { user } = useAuth();
  const currency = user?.base_currency ?? "EUR";
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [budgetModal, setBudgetModal] = useState(false);
  const [goalModal, setGoalModal] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [limit, setLimit] = useState("");
  const [period, setPeriod] = useState<BudgetPeriod>("MONTHLY");
  const [threshold, setThreshold] = useState("80");
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [depositTarget, setDepositTarget] = useState<SavingsGoal | null>(null);
  const [depositAmount, setDepositAmount] = useState("");

  const budgetsQuery = useQuery<Budget[]>({ queryKey: ["budgets"], queryFn: () => api.get<Budget[]>("/budgets") });
  const goalsQuery = useQuery<SavingsGoal[]>({ queryKey: ["savings-goals"], queryFn: () => api.get<SavingsGoal[]>("/savings-goals") });
  const categoriesQuery = useQuery<Category[]>({ queryKey: ["categories"], queryFn: () => api.get<Category[]>("/categories") });

  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category.name])),
    [categoriesQuery.data]
  );

  const createBudget = useMutation({
    mutationFn: (payload: BudgetCreatePayload) => api.post<Budget>("/budgets", payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["budgets"] });
      setBudgetModal(false);
      setLimit("");
    },
  });
  const deleteBudget = useMutation({
    mutationFn: (id: string) => api.delete(`/budgets/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["budgets"] }),
  });
  const createGoal = useMutation({
    mutationFn: (payload: SavingsGoalCreatePayload) => api.post<SavingsGoal>("/savings-goals", payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      setGoalModal(false);
      setGoalName("");
      setGoalTarget("");
    },
  });
  const deleteGoal = useMutation({
    mutationFn: (id: string) => api.delete(`/savings-goals/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["savings-goals"] }),
  });
  const depositGoal = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) =>
      api.post<SavingsGoal>(`/savings-goals/${id}/deposit`, { amount }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      setDepositTarget(null);
    },
  });

  const budgetName = (budget: Budget) =>
    budget.category_id ? categoriesById.get(budget.category_id) ?? "Categoria" : "Budget globale";

  const openBudgetForm = () => {
    setCategoryId("");
    setLimit("");
    setPeriod("MONTHLY");
    setThreshold("80");
    setBudgetModal(true);
  };
  const openGoalForm = () => {
    setGoalName("");
    setGoalTarget("");
    setGoalModal(true);
  };
  const openDepositForm = (goal: SavingsGoal) => {
    setDepositAmount("");
    depositGoal.reset();
    setDepositTarget(goal);
  };

  const submitBudget = (event: FormEvent) => {
    event.preventDefault();
    createBudget.mutate({ category_id: categoryId || null, amount_limit: Number(limit), period, notify_threshold: Number(threshold) });
  };
  const submitGoal = (event: FormEvent) => {
    event.preventDefault();
    createGoal.mutate({ name: goalName.trim(), target_amount: Number(goalTarget), color: DEFAULT_COLOR, icon: "target" });
  };
  const submitDeposit = (event: FormEvent) => {
    event.preventDefault();
    if (depositTarget) depositGoal.mutate({ id: depositTarget.id, amount: Number(depositAmount) });
  };

  const askDeleteBudget = (budget: Budget) =>
    confirm({
      title: "Eliminare il budget?",
      message: `Il budget “${budgetName(budget)}” verrà eliminato definitivamente. I movimenti non cambiano.`,
      confirmLabel: "Elimina budget",
      danger: true,
      onConfirm: () => deleteBudget.mutateAsync(budget.id),
    });
  const askDeleteGoal = (goal: SavingsGoal) =>
    confirm({
      title: "Eliminare l'obiettivo?",
      message: `“${goal.name}” verrà eliminato definitivamente, insieme al risparmio registrato di ${formatCurrency(goal.current_amount, currency)}.`,
      confirmLabel: "Elimina obiettivo",
      danger: true,
      onConfirm: () => deleteGoal.mutateAsync(goal.id),
    });

  return (
    <div className="space-y-8">
      <PageHeader title="Budget e risparmio" description="Definisci limiti di spesa e trasforma gli obiettivi futuri in progressi misurabili." />

      <div className="grid gap-8 xl:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-6">
          <div className="mb-6 flex items-center justify-between">
            <div><h2 className="font-bold text-ink">Budget di spesa</h2><p className="mt-1 text-xs text-muted">Controlla quanto puoi ancora spendere.</p></div>
            <button className={primaryButtonClass} onClick={openBudgetForm}><Plus className="h-4 w-4" /> Budget</button>
          </div>
          {budgetsQuery.isLoading ? <LoadingState /> : budgetsQuery.isError ? <ErrorState message={errorMessage(budgetsQuery.error)} /> : !budgetsQuery.data?.length ? (
            <EmptyState icon={CircleDollarSign} title="Nessun budget attivo" description="Imposta un limite mensile globale o dedicato a una categoria." />
          ) : (
            <div className="space-y-4">
              {budgetsQuery.data.map((budget) => {
                const progress = Math.min(Math.max(budget.usage_percentage, 0), 100);
                const exceeded = Number(budget.spent_amount) > Number(budget.amount_limit); // the percentage stops at 100
                const warning = budget.usage_percentage >= budget.notify_threshold;
                return (
                  <article key={budget.id} className="rounded-2xl border border-line p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="text-sm font-bold text-ink">{budgetName(budget)}</p><p className="mt-1 text-xs text-muted">{budget.period === "MONTHLY" ? "Mensile" : "Annuale"}</p></div>
                      <button aria-label="Elimina budget" onClick={() => askDeleteBudget(budget)} className="rounded-lg p-2 text-muted transition hover:bg-danger/10 hover:text-danger"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-4 flex items-end justify-between"><p className="text-xl font-extrabold text-ink">{formatCurrency(budget.spent_amount, currency)}</p><p className="text-xs font-semibold text-muted">di {formatCurrency(budget.amount_limit, currency)}</p></div>
                    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-panel"><div className={`h-full rounded-full transition-all ${exceeded ? "bg-danger" : warning ? "bg-warning" : "bg-action"}`} style={{ width: `${progress}%` }} /></div>
                    <p className={`mt-2 text-xs font-semibold ${exceeded ? "text-danger" : warning ? "text-warning" : "text-muted"}`}>{exceeded ? `Superato di ${formatCurrency(Number(budget.spent_amount) - Number(budget.amount_limit), currency)}` : `${budget.usage_percentage.toFixed(0)}% utilizzato · ${formatCurrency(budget.remaining_amount, currency)} disponibili`}</p>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-6">
          <div className="mb-6 flex items-center justify-between">
            <div><h2 className="font-bold text-ink">Obiettivi di risparmio</h2><p className="mt-1 text-xs text-muted">Metti da parte denaro con uno scopo.</p></div>
            <button className={secondaryButtonClass} onClick={openGoalForm}><Plus className="h-4 w-4" /> Obiettivo</button>
          </div>
          {goalsQuery.isLoading ? <LoadingState /> : goalsQuery.isError ? <ErrorState message={errorMessage(goalsQuery.error)} /> : !goalsQuery.data?.length ? (
            <EmptyState icon={Target} title="Nessun obiettivo" description="Crea un traguardo per un viaggio, un acquisto o il fondo emergenze." />
          ) : (
            <div className="space-y-4">
              {goalsQuery.data.map((goal) => (
                <article key={goal.id} className="rounded-2xl bg-panel p-5">
                  <div className="flex items-start justify-between"><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-action"><Target className="h-5 w-5" /></div><div><p className="text-sm font-bold">{goal.name}</p><p className="mt-0.5 text-xs text-muted">{goal.progress_percentage.toFixed(0)}% completato</p></div></div><button aria-label="Elimina obiettivo" onClick={() => askDeleteGoal(goal)} className="rounded-lg p-2 text-muted transition hover:bg-danger/10 hover:text-danger"><Trash2 className="h-4 w-4" /></button></div>
                  <div className="mt-5 h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-action" style={{ width: `${Math.min(goal.progress_percentage, 100)}%` }} /></div>
                  <div className="mt-4 flex items-end justify-between"><p className="text-lg font-extrabold">{formatCurrency(goal.current_amount, currency)}</p><p className="text-xs text-muted">Obiettivo {formatCurrency(goal.target_amount, currency)}</p></div>
                  {!goal.is_completed && <button type="button" onClick={() => openDepositForm(goal)} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-control px-3 py-2 text-xs font-bold text-ink transition hover:bg-surface"><Wallet className="h-3.5 w-3.5" /> Aggiungi fondi</button>}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal open={budgetModal} onClose={() => setBudgetModal(false)} title="Nuovo budget" description="Riceverai un segnale visivo quando raggiungi la soglia indicata.">
        <form className="space-y-5" onSubmit={submitBudget}>
          <Field label="Categoria" htmlFor="budget-category"><SelectInput id="budget-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Tutte le spese</option>{(categoriesQuery.data ?? []).filter((item) => item.type === "EXPENSE").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectInput></Field>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Limite" htmlFor="budget-limit"><TextInput id="budget-limit" required min="0.01" step="0.01" type="number" value={limit} onChange={(event) => setLimit(event.target.value)} placeholder="500" /></Field><Field label="Periodo" htmlFor="budget-period"><SelectInput id="budget-period" value={period} onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}><option value="MONTHLY">Mensile</option><option value="YEARLY">Annuale</option></SelectInput></Field></div>
          <Field label="Soglia di avviso (%)" htmlFor="budget-threshold"><TextInput id="budget-threshold" required min="1" max="100" type="number" value={threshold} onChange={(event) => setThreshold(event.target.value)} /></Field>
          <FormError message={createBudget.isError ? errorMessage(createBudget.error) : null} />
          <div className="flex justify-end gap-3"><button type="button" className={secondaryButtonClass} onClick={() => setBudgetModal(false)}>Annulla</button><button type="submit" className={primaryButtonClass} disabled={createBudget.isPending}>Crea budget</button></div>
        </form>
      </Modal>

      <Modal open={goalModal} onClose={() => setGoalModal(false)} title="Nuovo obiettivo di risparmio">
        <form className="space-y-5" onSubmit={submitGoal}>
          <Field label="Nome" htmlFor="goal-name"><TextInput id="goal-name" required value={goalName} onChange={(event) => setGoalName(event.target.value)} placeholder="Es. Fondo emergenze" /></Field>
          <Field label="Importo obiettivo" htmlFor="goal-target"><TextInput id="goal-target" required min="0.01" step="0.01" type="number" value={goalTarget} onChange={(event) => setGoalTarget(event.target.value)} /></Field>
          <FormError message={createGoal.isError ? errorMessage(createGoal.error) : null} />
          <div className="flex justify-end gap-3"><button type="button" className={secondaryButtonClass} onClick={() => setGoalModal(false)}>Annulla</button><button type="submit" className={primaryButtonClass} disabled={createGoal.isPending}>Crea obiettivo</button></div>
        </form>
      </Modal>

      <Modal open={depositTarget !== null} onClose={() => setDepositTarget(null)} title="Aggiungi fondi" description={depositTarget?.name}>
        {depositTarget && (
          <form className="space-y-5" onSubmit={submitDeposit}>
            <Field
              label="Importo da aggiungere"
              htmlFor="deposit-amount"
              hint={`Nuovo totale: ${formatCurrency(Number(depositTarget.current_amount) + Number(depositAmount), currency)} di ${formatCurrency(depositTarget.target_amount, currency)}`}
            >
              <TextInput id="deposit-amount" required min="0.01" step="0.01" type="number" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} />
            </Field>
            <FormError message={depositGoal.isError ? errorMessage(depositGoal.error) : null} />
            <div className="flex justify-end gap-3"><button type="button" className={secondaryButtonClass} onClick={() => setDepositTarget(null)}>Annulla</button><button type="submit" className={primaryButtonClass} disabled={depositGoal.isPending}>Aggiungi fondi</button></div>
          </form>
        )}
      </Modal>

      {confirmDialog}
    </div>
  );
}
