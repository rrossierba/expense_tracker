"use client";

import type { LucideIcon } from "lucide-react";
import { AlertCircle, Loader2 } from "lucide-react";
import { useI18n } from "../providers/i18n-provider";

/** Spinner with a label, shown while data loads. */
export function LoadingState({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-48 items-center justify-center gap-3 text-sm font-medium text-muted">
      <Loader2 className="h-5 w-5 animate-spin text-action" />
      {label ?? t.common.loadingData}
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

/** Placeholder with icon, title and description for an empty list. */
export function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 py-6">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 max-w-[50ch] text-[15px] text-muted">{description}</p>
      </div>
    </div>
  );
}
