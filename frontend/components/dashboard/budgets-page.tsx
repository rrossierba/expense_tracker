"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleDollarSign, Plus, Target } from "lucide-react";
import { api } from "../../lib/api-client";
import { allCategoriesQuery } from "../../lib/categories";
import { DEFAULT_COLOR } from "../../lib/colors";
import { cn, todayIn } from "../../lib/utils";
import type { Budget, BudgetPeriod, SavingsGoal } from "../../types/budget";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import { primaryButtonClass, secondaryButtonClass } from "../shared/form-controls";
import { PageHeader } from "../shared/page-header";
import { useConfirm } from "../shared/use-confirm";
import { BudgetDialog, GoalDialog, GoalMoneyDialog } from "./budget-dialogs";

/** Name | bar | amount; on narrow screens the bar goes below the other two. */
const ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_9rem] md:gap-x-7 sm:px-3";
const BAR_CELL = "col-span-full row-start-2 md:col-span-1 md:col-start-2 md:row-start-1";

const PERIODS: BudgetPeriod[] = ["MONTHLY", "YEARLY"];

/** Position of `today` (YYYY-MM-DD), counted from 1, and length in days of its month or year. */
function periodDays(period: BudgetPeriod, today: string) {
  const [year, month] = today.split("-").map(Number);
  const isMonthly = period === "MONTHLY";
  const start = Date.UTC(year, isMonthly ? month - 1 : 0, 1);
  const next = isMonthly ? Date.UTC(year, month, 1) : Date.UTC(year + 1, 0, 1);
  const days = (from: number, to: number) => Math.round((to - from) / 86_400_000);
  return { day: days(start, Date.parse(today)) + 1, length: days(start, next) };
}

/** The dialog that is open, with the item it is about (null for a new one). */
type OpenDialog =
  | { kind: "budget"; budget: Budget | null }
  | { kind: "goal"; goal: SavingsGoal | null }
  | { kind: "money"; goal: SavingsGoal; action: "deposit" | "withdraw" };

/**
 * Budgets, with the spending of their period against the days gone by, and
 * savings goals, with deposits and withdrawals.
 */
export default function BudgetsPage() {
  const { user } = useAuth();
  const { t, formatCurrency, formatDay, monthName } = useI18n();
  const currency = user?.base_currency ?? "EUR";
  const today = todayIn(user?.timezone);
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { confirm, confirmDialog } = useConfirm();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const closeDialog = () => setDialog(null);

  const budgetsQuery = useQuery<Budget[]>({
    queryKey: ["budgets"],
    queryFn: () => api.get<Budget[]>("/budgets"),
  });
  const goalsQuery = useQuery<SavingsGoal[]>({
    queryKey: ["savings-goals"],
    queryFn: () => api.get<SavingsGoal[]>("/savings-goals"),
  });
  const categoriesQuery = useQuery(allCategoriesQuery);
  const categoriesById = new Map(
    (categoriesQuery.data ?? []).map((category) => [category.id, category])
  );

  const deleteBudget = useMutation({
    mutationFn: (id: string) => api.delete(`/budgets/${id}`),
    onSuccess: async () => {
      closeDialog();
      await queryClient.invalidateQueries({ queryKey: ["budgets"] });
      notify(t.notices.budgetDeleted);
    },
  });
  const deleteGoal = useMutation({
    mutationFn: (id: string) => api.delete(`/savings-goals/${id}`),
    onSuccess: async () => {
      closeDialog();
      await queryClient.invalidateQueries({ queryKey: ["savings-goals"] });
      notify(t.notices.goalDeleted);
    },
  });

  const budgetName = (budget: Budget) =>
    budget.category_id
      ? (categoriesById.get(budget.category_id)?.name ?? t.common.category)
      : t.common.allExpenses;

  const askDeleteBudget = (budget: Budget) =>
    confirm({
      title: t.budgets.deleteTitle,
      message: t.budgets.deleteMessage(budgetName(budget)),
      confirmLabel: t.budgets.deleteConfirm,
      danger: true,
      onConfirm: () => deleteBudget.mutateAsync(budget.id),
    });
  const askDeleteGoal = (goal: SavingsGoal) =>
    confirm({
      title: t.goals.deleteTitle,
      message: t.goals.deleteMessage(goal.name, formatCurrency(goal.current_amount, currency)),
      confirmLabel: t.goals.deleteConfirm,
      danger: true,
      onConfirm: () => deleteGoal.mutateAsync(goal.id),
    });

  return (
    <div>
      <PageHeader title={t.budgets.title} />

      <section className="mt-9">
        <SectionHeader title={t.budgets.budgets}>
          <button
            type="button"
            className={primaryButtonClass}
            onClick={() => setDialog({ kind: "budget", budget: null })}
          >
            <Plus className="h-4 w-4" /> {t.budgets.newBudget}
          </button>
        </SectionHeader>
        {budgetsQuery.isPending ? (
          <LoadingState />
        ) : budgetsQuery.isError ? (
          <LoadError error={budgetsQuery.error} onRetry={() => budgetsQuery.refetch()} />
        ) : !budgetsQuery.data.length ? (
          <EmptyState
            icon={CircleDollarSign}
            title={t.budgets.emptyTitle}
            description={t.budgets.emptyDescription}
          />
        ) : (
          PERIODS.map((period) => {
            // The budget on all the expenses comes first
            const budgets = budgetsQuery.data
              .filter((budget) => budget.period === period)
              .sort(
                (a, b) =>
                  Number(!!a.category_id) - Number(!!b.category_id) ||
                  budgetName(a).localeCompare(budgetName(b), t.intl)
              );
            if (!budgets.length) return null;
            const { day, length } = periodDays(period, today);
            const elapsed = (day / length) * 100;
            return (
              <div key={period} className="mt-5">
                <div className={cn(ROW_COLUMNS, "items-end border-b border-line pb-1.5")}>
                  <h3 className="font-semibold">
                    {period === "MONTHLY" ? monthName(today) : t.budgets.year(today.slice(0, 4))}
                  </h3>
                  {/* The label stays inside the bar at both ends */}
                  <p className={cn(BAR_CELL, "relative h-5 text-sm text-muted")}>
                    <span
                      className="absolute whitespace-nowrap"
                      style={{ left: `${elapsed}%`, transform: `translateX(-${elapsed}%)` }}
                    >
                      {t.budgets.today(formatDay(today))}
                    </span>
                  </p>
                </div>
                <ul>
                  {budgets.map((budget) => (
                    <li key={budget.id}>
                      <BudgetRow
                        budget={budget}
                        name={budgetName(budget)}
                        color={categoriesById.get(budget.category_id ?? "")?.color}
                        currency={currency}
                        elapsed={elapsed}
                        daysLeft={period === "MONTHLY" ? length - day + 1 : null}
                        onOpen={() => setDialog({ kind: "budget", budget })}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>

      <section className="mt-11">
        <SectionHeader title={t.goals.title}>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => setDialog({ kind: "goal", goal: null })}
          >
            <Plus className="h-4 w-4" /> {t.goals.newGoal}
          </button>
        </SectionHeader>
        {goalsQuery.isPending ? (
          <LoadingState />
        ) : goalsQuery.isError ? (
          <LoadError error={goalsQuery.error} onRetry={() => goalsQuery.refetch()} />
        ) : !goalsQuery.data.length ? (
          <EmptyState
            icon={Target}
            title={t.goals.emptyTitle}
            description={t.goals.emptyDescription}
          />
        ) : (
          <ul className="mt-4 border-t border-line">
            {[...goalsQuery.data]
              .sort((a, b) => a.created_at.localeCompare(b.created_at))
              .map((goal) => (
                <li key={goal.id} className="border-b border-line">
                  <GoalRow
                    goal={goal}
                    currency={currency}
                    onOpen={() => setDialog({ kind: "goal", goal })}
                    onMove={(action) => setDialog({ kind: "money", goal, action })}
                  />
                </li>
              ))}
          </ul>
        )}
      </section>

      {dialog?.kind === "budget" && (
        <BudgetDialog
          budget={dialog.budget}
          categories={categoriesQuery.data ?? []}
          onClose={closeDialog}
          onDelete={askDeleteBudget}
        />
      )}
      {dialog?.kind === "goal" && (
        <GoalDialog goal={dialog.goal} onClose={closeDialog} onDelete={askDeleteGoal} />
      )}
      {dialog?.kind === "money" && (
        <GoalMoneyDialog
          goal={dialog.goal}
          action={dialog.action}
          currency={currency}
          onClose={closeDialog}
        />
      )}
      {confirmDialog}
    </div>
  );
}

/** Title of a section, with its button. */
function SectionHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/** Error of a list that did not load, with a button to try again. */
function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t, errorMessage } = useI18n();
  return (
    <div className="mt-4">
      <ErrorState message={errorMessage(error)} />
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 min-h-11 font-semibold text-action underline"
      >
        {t.common.retry}
      </button>
    </div>
  );
}

/** Horizontal bar filled up to `value` out of `max`. */
function Bar({ value, max, className }: { value: number; max: number; className: string }) {
  return (
    <span className="block h-3.5 overflow-hidden rounded-[3px] bg-line">
      <span
        className={cn(
          "block h-full origin-left animate-fill rounded-r-[3px] transition-[width] duration-500 ease-soft",
          className
        )}
        style={{ width: `${Math.min((value / max) * 100, 100)}%` }}
      />
    </span>
  );
}

/** One budget; a click opens it. */
function BudgetRow({
  budget,
  name,
  color,
  currency,
  elapsed,
  daysLeft,
  onOpen,
}: {
  budget: Budget;
  name: string;
  color?: string | null;
  currency: string;
  /** Part of the period gone by, as a percentage. */
  elapsed: number;
  /** Days left, today included, or null not to show the amount per day. */
  daysLeft: number | null;
  onOpen: () => void;
}) {
  const { t, formatCurrency } = useI18n();
  const spent = Number(budget.spent_amount);
  const limit = Number(budget.amount_limit);
  const left = limit - spent;
  // Not from usage_percentage, which the backend stops at 100
  const isExceeded = left < 0;
  const isWarning = !isExceeded && (spent / limit) * 100 >= budget.notify_threshold;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        ROW_COLUMNS,
        "w-full items-center gap-y-2.5 rounded-md py-3.5 text-left hover:bg-panel"
      )}
    >
      <span className="min-w-0 font-semibold wrap-anywhere">
        {budget.category_id && (
          <span
            aria-hidden="true"
            className="mr-2 inline-block h-2.5 w-2.5 rounded-xs"
            style={{ backgroundColor: color ?? DEFAULT_COLOR }}
          />
        )}
        {name}
      </span>
      <span className="text-right md:col-start-3">
        <span
          className={cn(
            "block whitespace-nowrap text-lg font-bold tabular-nums",
            isExceeded && "text-danger"
          )}
        >
          {formatCurrency(Math.abs(left), currency)}
        </span>
        <span
          className={cn(
            "block text-sm",
            isExceeded ? "text-danger" : isWarning ? "text-warning" : "text-muted"
          )}
        >
          {isExceeded
            ? t.budgets.overLimit
            : isWarning
              ? t.budgets.overThreshold(budget.notify_threshold)
              : t.budgets.left}
        </span>
      </span>
      <span className={BAR_CELL}>
        <span className="relative block">
          <Bar
            value={spent}
            max={limit}
            className={isExceeded ? "bg-danger" : isWarning ? "bg-warning" : "bg-action"}
          />
          {/* Today: a bar that goes past it is spending faster than the time */}
          <span
            aria-hidden="true"
            className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 bg-ink"
            style={{ left: `${elapsed}%` }}
          />
        </span>
        <span className="mt-2 block text-sm tabular-nums text-muted">
          {t.budgets.amountOf(formatCurrency(spent, currency), formatCurrency(limit, currency))}
          {daysLeft && left > 0
            ? `. ${t.budgets.leftPerDay(formatCurrency(left / daysLeft, currency))}`
            : ""}
        </span>
      </span>
    </button>
  );
}

/** One savings goal: a click opens it, the buttons move money in and out. */
function GoalRow({
  goal,
  currency,
  onOpen,
  onMove,
}: {
  goal: SavingsGoal;
  currency: string;
  onOpen: () => void;
  onMove: (action: "deposit" | "withdraw") => void;
}) {
  const { t, formatCurrency } = useI18n();
  const saved = Number(goal.current_amount);
  const target = Number(goal.target_amount);
  // Not from is_completed, which does not follow the changes of the target
  const isReached = saved >= target;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_13rem] lg:items-center">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          ROW_COLUMNS,
          "w-full items-center gap-y-2.5 rounded-md py-3.5 text-left hover:bg-panel"
        )}
      >
        <span className="min-w-0 font-semibold wrap-anywhere">{goal.name}</span>
        <span className="text-right md:col-start-3">
          {isReached ? (
            <span className="text-lg font-bold text-income">{t.goals.reached}</span>
          ) : (
            <>
              <span className="block whitespace-nowrap text-lg font-bold tabular-nums">
                {formatCurrency(target - saved, currency)}
              </span>
              <span className="block text-sm text-muted">{t.goals.left}</span>
            </>
          )}
        </span>
        <span className={BAR_CELL}>
          <Bar value={saved} max={target} className="bg-action" />
          <span className="mt-2 block text-sm tabular-nums text-muted">
            {t.budgets.amountOf(formatCurrency(saved, currency), formatCurrency(target, currency))}
          </span>
        </span>
      </button>
      <div className="flex gap-2 pb-3.5 sm:px-3 lg:justify-end lg:pb-0">
        {!isReached && (
          <button
            type="button"
            aria-label={t.goals.depositTo(goal.name)}
            className={secondaryButtonClass}
            onClick={() => onMove("deposit")}
          >
            {t.goals.deposit}
          </button>
        )}
        {saved > 0 && (
          <button
            type="button"
            aria-label={t.goals.withdrawFrom(goal.name)}
            className={secondaryButtonClass}
            onClick={() => onMove("withdraw")}
          >
            {t.goals.withdraw}
          </button>
        )}
      </div>
    </div>
  );
}
