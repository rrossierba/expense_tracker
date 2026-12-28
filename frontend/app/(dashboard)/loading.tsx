"use client";

import { useI18n } from "../../components/providers/i18n-provider";

// Shown at once when navigating between dashboard pages. Pages are rendered
// per request (CSP nonce), so without a loading boundary Next.js would not
// prefetch them and a click would wait for the server before changing screen.
// No user data, only a label in the language of the user; it renders inside
// the layout's ProtectedRoute like the pages themselves.
export default function DashboardLoading() {
  const { t } = useI18n();
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">{t.common.loading}</span>
      <div className="space-y-2">
        <div className="h-8 w-48 rounded-lg bg-panel" />
        <div className="h-4 w-72 rounded bg-panel" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 rounded-lg bg-panel" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-64 rounded-lg bg-panel" />
        <div className="h-64 rounded-lg bg-panel lg:col-span-2" />
      </div>
    </div>
  );
}
