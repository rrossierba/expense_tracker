"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import { cn, formatCurrency } from "../../lib/utils";
import type {
  Budget,
  BudgetCreatePayload,
  BudgetPeriod,
  BudgetUpdatePayload,
  SavingsGoal,
  SavingsGoalCreatePayload,
  SavingsGoalUpdatePayload,
} from "../../types/budget";
import type { Category } from "../../types/category";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";

/**
 * Mutation that saves a form, refreshes the queries under `queryKey` and then
 * closes the dialog.
 */
function useSave(queryKey: string, request: () => Promise<unknown>, onClose: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [queryKey] });
      onClose();
    },
  });
}

/** Form of a dialog, with its error message and its buttons. */
function DialogForm({
  save,
  label = "Salva",
  onClose,
  onDelete,
  children,
}: {
  save: ReturnType<typeof useSave>;
  /** Label of the submit button. */
  label?: string;
  onClose: () => void;
  /** Shows the delete button. */
  onDelete?: () => void;
  children: ReactNode;
}) {
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {children}
      <FormError message={save.error?.message ?? null} />
      <div className="flex flex-wrap justify-end gap-3 pt-2">
        {onDelete && (
          <button
            type="button"
            className={cn(
              secondaryButtonClass,
              "mr-auto border-transparent px-2 text-danger enabled:hover:bg-danger/10"
            )}
            disabled={save.isPending}
            onClick={onDelete}
          >
            Elimina
          </button>
        )}
        <button type="button" className={secondaryButtonClass} onClick={onClose}>
          Annulla
        </button>
        <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
          {save.isPending ? "Salvataggio…" : label}
        </button>
      </div>
    </form>
  );
}

/**
 * Form to create a budget, or to edit `budget`. Its fields start from the
 * budget when it is mounted, so render it only while it is open.
 */
export function BudgetDialog({
  budget,
  categories,
  onClose,
  onDelete,
}: {
  budget: Budget | null;
  categories: Category[];
  onClose: () => void;
  onDelete: (budget: Budget) => void;
}) {
  const [categoryId, setCategoryId] = useState(budget?.category_id ?? "");
  const [limit, setLimit] = useState(budget ? String(budget.amount_limit) : "");
  const [period, setPeriod] = useState<BudgetPeriod>(budget?.period ?? "MONTHLY");
  const [threshold, setThreshold] = useState(String(budget?.notify_threshold ?? 80));

  const save = useSave(
    "budgets",
    () => {
      const values: BudgetUpdatePayload = {
        amount_limit: Number(limit),
        period,
        notify_threshold: Number(threshold),
      };
      return budget
        ? api.patch(`/budgets/${budget.id}`, values)
        : api.post("/budgets", {
            ...values,
            category_id: categoryId || null,
          } as BudgetCreatePayload);
    },
    onClose
  );

  return (
    <Modal open title={budget ? "Modifica budget" : "Nuovo budget"} onClose={onClose}>
      <DialogForm
        save={save}
        onClose={onClose}
        onDelete={budget ? () => onDelete(budget) : undefined}
      >
        <Field
          label="Categoria"
          htmlFor="budget-category"
          hint={
            budget ? "Per un'altra categoria crea un nuovo budget." : "Comprende le sottocategorie."
          }
        >
          <SelectInput
            id="budget-category"
            disabled={!!budget}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">Tutte le spese</option>
            {categories
              .filter((category) => category.type === "EXPENSE")
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </SelectInput>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Limite" htmlFor="budget-limit">
            <TextInput
              id="budget-limit"
              required
              min="0.01"
              step="0.01"
              type="number"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              placeholder="0,00"
            />
          </Field>
          <Field label="Periodo" htmlFor="budget-period">
            <SelectInput
              id="budget-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}
            >
              <option value="MONTHLY">Mensile</option>
              <option value="YEARLY">Annuale</option>
            </SelectInput>
          </Field>
        </div>
        <Field
          label="Soglia di avviso (%)"
          htmlFor="budget-threshold"
          hint="Da qui in poi la barra cambia colore."
        >
          <TextInput
            id="budget-threshold"
            required
            min="1"
            max="100"
            type="number"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
          />
        </Field>
      </DialogForm>
    </Modal>
  );
}

/** Form to create a savings goal, or to edit `goal`; see {@link BudgetDialog}. */
export function GoalDialog({
  goal,
  onClose,
  onDelete,
}: {
  goal: SavingsGoal | null;
  onClose: () => void;
  onDelete: (goal: SavingsGoal) => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target_amount) : "");

  const save = useSave(
    "savings-goals",
    () => {
      const values = { name: name.trim(), target_amount: Number(target) };
      return goal
        ? api.patch(`/savings-goals/${goal.id}`, values satisfies SavingsGoalUpdatePayload)
        : api.post("/savings-goals", {
            ...values,
            color: DEFAULT_COLOR,
            icon: "target",
          } satisfies SavingsGoalCreatePayload);
    },
    onClose
  );

  return (
    <Modal open title={goal ? "Modifica obiettivo" : "Nuovo obiettivo"} onClose={onClose}>
      <DialogForm
        save={save}
        onClose={onClose}
        onDelete={goal ? () => onDelete(goal) : undefined}
      >
        <Field label="Nome" htmlFor="goal-name">
          <TextInput
            id="goal-name"
            required
            pattern=".*\S.*"
            title="Scrivi un nome"
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Es. Fondo emergenze"
          />
        </Field>
        <Field label="Importo da raggiungere" htmlFor="goal-target">
          <TextInput
            id="goal-target"
            required
            min="0.01"
            step="0.01"
            type="number"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder="0,00"
          />
        </Field>
      </DialogForm>
    </Modal>
  );
}

/** Form to add money to a savings goal, or to take it out. */
export function GoalMoneyDialog({
  goal,
  action,
  currency,
  onClose,
}: {
  goal: SavingsGoal;
  action: "deposit" | "withdraw";
  currency: string;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState("");
  const isDeposit = action === "deposit";
  const current = Number(goal.current_amount);
  const total = current + (isDeposit ? 1 : -1) * Number(amount);

  const save = useSave(
    "savings-goals",
    () => api.post(`/savings-goals/${goal.id}/${action}`, { amount: Number(amount) }),
    onClose
  );

  return (
    <Modal
      open
      title={isDeposit ? `Aggiungi a ${goal.name}` : `Preleva da ${goal.name}`}
      onClose={onClose}
    >
      <DialogForm save={save} label={isDeposit ? "Aggiungi" : "Preleva"} onClose={onClose}>
        <Field
          label="Importo"
          htmlFor="goal-amount"
          hint={
            Number(amount) > 0 && total >= 0
              ? `Nuovo totale: ${formatCurrency(total, currency)}`
              : `Ora ci sono ${formatCurrency(current, currency)}`
          }
        >
          <TextInput
            id="goal-amount"
            required
            min="0.01"
            max={isDeposit ? undefined : current}
            step="0.01"
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0,00"
          />
        </Field>
        <p className="text-[15px] text-muted">
          Il saldo dei conti non cambia: per spostare denaro registra un trasferimento.
        </p>
      </DialogForm>
    </Modal>
  );
}
