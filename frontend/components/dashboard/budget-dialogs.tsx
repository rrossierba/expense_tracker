"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { selectableCategories } from "../../lib/categories";
import { DEFAULT_COLOR } from "../../lib/colors";
import { cn } from "../../lib/utils";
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
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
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
 * closes the dialog and shows `notice`.
 */
function useSave(
  queryKey: string,
  request: () => Promise<unknown>,
  onClose: () => void,
  notice: string
) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: request,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [queryKey] });
      onClose();
      notify(notice);
    },
  });
}

/** Form of a dialog, with its error message and its buttons. */
function DialogForm({
  save,
  label,
  onClose,
  onDelete,
  children,
}: {
  save: ReturnType<typeof useSave>;
  /** Label of the submit button, by default "Save". */
  label?: string;
  onClose: () => void;
  /** Shows the delete button. */
  onDelete?: () => void;
  children: ReactNode;
}) {
  const { t, errorMessage } = useI18n();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {children}
      <FormError message={save.error ? errorMessage(save.error) : null} />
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
            {t.common.delete}
          </button>
        )}
        <button type="button" className={secondaryButtonClass} onClick={onClose}>
          {t.common.cancel}
        </button>
        <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
          {save.isPending ? t.common.saving : (label ?? t.common.save)}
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
  const { t } = useI18n();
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
    onClose,
    t.notices.budgetSaved
  );

  return (
    <Modal open title={budget ? t.budgets.editBudget : t.budgets.newBudget} onClose={onClose}>
      <DialogForm
        save={save}
        onClose={onClose}
        onDelete={budget ? () => onDelete(budget) : undefined}
      >
        <Field
          label={t.common.category}
          htmlFor="budget-category"
          hint={budget ? t.budgets.otherCategoryHint : t.budgets.categoryHint}
        >
          <SelectInput
            id="budget-category"
            disabled={!!budget}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">{t.common.allExpenses}</option>
            {selectableCategories(categories, "EXPENSE", budget?.category_id).map((category) => (
              <option key={category.id} value={category.id}>
                {category.is_archived ? t.categories.archivedName(category.name) : category.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.budgets.limit} htmlFor="budget-limit">
            <TextInput
              id="budget-limit"
              required
              min="0.01"
              step="0.01"
              type="number"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              placeholder={t.common.zeroAmount}
            />
          </Field>
          <Field label={t.budgets.period} htmlFor="budget-period">
            <SelectInput
              id="budget-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}
            >
              <option value="MONTHLY">{t.budgets.monthly}</option>
              <option value="YEARLY">{t.budgets.yearly}</option>
            </SelectInput>
          </Field>
        </div>
        <Field
          label={t.budgets.threshold}
          htmlFor="budget-threshold"
          hint={t.budgets.thresholdHint}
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
  const { t } = useI18n();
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
    onClose,
    t.notices.goalSaved
  );

  return (
    <Modal open title={goal ? t.goals.editGoal : t.goals.newGoal} onClose={onClose}>
      <DialogForm
        save={save}
        onClose={onClose}
        onDelete={goal ? () => onDelete(goal) : undefined}
      >
        <Field label={t.common.name} htmlFor="goal-name">
          <TextInput
            id="goal-name"
            required
            pattern=".*\S.*"
            title={t.goals.nameRequired}
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.goals.namePlaceholder}
          />
        </Field>
        <Field label={t.goals.target} htmlFor="goal-target">
          <TextInput
            id="goal-target"
            required
            min="0.01"
            step="0.01"
            type="number"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder={t.common.zeroAmount}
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
  const { t, formatCurrency } = useI18n();
  const [amount, setAmount] = useState("");
  const isDeposit = action === "deposit";
  const current = Number(goal.current_amount);
  const total = current + (isDeposit ? 1 : -1) * Number(amount);

  const save = useSave(
    "savings-goals",
    () => api.post(`/savings-goals/${goal.id}/${action}`, { amount: Number(amount) }),
    onClose,
    t.notices.goalSaved
  );

  return (
    <Modal
      open
      title={isDeposit ? t.goals.depositTo(goal.name) : t.goals.withdrawFrom(goal.name)}
      onClose={onClose}
    >
      <DialogForm
        save={save}
        label={isDeposit ? t.goals.deposit : t.goals.withdraw}
        onClose={onClose}
      >
        <Field
          label={t.common.amount}
          htmlFor="goal-amount"
          hint={
            Number(amount) > 0 && total >= 0
              ? t.goals.newTotal(formatCurrency(total, currency))
              : t.goals.currentTotal(formatCurrency(current, currency))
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
            placeholder={t.common.zeroAmount}
          />
        </Field>
        <p className="text-[15px] text-muted">
          {t.goals.balanceHint}
        </p>
      </DialogForm>
    </Modal>
  );
}
