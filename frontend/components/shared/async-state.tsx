"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle } from "lucide-react";
import { useI18n } from "../providers/i18n-provider";

/** What {@link LoadingState} stands for: rows of a list, accounts or a chart. */
type LoadingShape = "rows" | "notes" | "chart";

/** How many blocks to show for a {@link LoadingShape}, with their classes and those of the list. */
function loadingBlocks(shape: LoadingShape) {
  switch (shape) {
    case "notes":
      return { count: 3, list: "grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3", item: "h-26 sm:h-36" };
    case "chart":
      return { count: 1, list: "", item: "h-64" };
    default:
      return { count: 5, list: "space-y-3", item: "h-11" };
  }
}

/** Placeholder with the shape of the content, shown while data loads; the label is for screen readers. */
export function LoadingState({
  label,
  shape = "rows",
}: {
  label?: string;
  shape?: LoadingShape;
}) {
  const { t } = useI18n();
  const { count, list, item } = loadingBlocks(shape);
  return (
    <div role="status" className="mt-4 animate-pulse">
      <span className="sr-only">{label ?? t.common.loadingData}</span>
      <div className={list}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={`${item} rounded-lg bg-panel`} />
        ))}
      </div>
    </div>
  );
}

/** Error box with a message, shown when data cannot be loaded. */
export function ErrorState({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md bg-danger/10 p-4 text-danger">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
      <p className="font-medium">{message}</p>
    </div>
  );
}

/** Error with a button to load the data again. */
export function RetryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t, errorMessage } = useI18n();
  return (
    <div className="mt-6">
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

/** Placeholder with icon, title and description for an empty list, and what to do about it. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-6">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 max-w-[50ch] text-[15px] text-muted">{description}</p>
        {children && <div className="mt-4">{children}</div>}
      </div>
    </div>
  );
}
