"use client";

import { useI18n } from "../providers/i18n-provider";
import { primaryButtonClass } from "./form-controls";

/** In place of a page that could not be shown because of an unexpected error. */
export function PageError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="max-w-md">
      <h1 className="text-3xl font-bold leading-tight tracking-tight">{t.errorPages.errorTitle}</h1>
      <p className="mt-2 text-muted">{t.errorPages.errorDescription}</p>
      <button type="button" onClick={onRetry} className={`${primaryButtonClass} mt-6`}>
        {t.common.retry}
      </button>
    </div>
  );
}
