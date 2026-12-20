// Shown at once when navigating between dashboard pages. Pages are rendered
// per request (CSP nonce), so without a loading boundary Next.js would not
// prefetch them and a click would wait for the server before changing screen.
// Static markup only: no user data, and it renders inside the layout's
// ProtectedRoute like the pages themselves.
export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-live="polite">
      <span className="sr-only">Caricamento...</span>
      <div className="space-y-2">
        <div className="h-8 w-48 rounded-lg bg-gray-200" />
        <div className="h-4 w-72 rounded bg-gray-200" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 rounded-2xl bg-gray-200" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-64 rounded-2xl bg-gray-200" />
        <div className="h-64 rounded-2xl bg-gray-200 lg:col-span-2" />
      </div>
    </div>
  );
}
