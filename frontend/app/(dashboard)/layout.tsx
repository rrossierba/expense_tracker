import type { ReactNode } from "react";
import { PageSkeleton } from "../../components/shared/page-skeleton";
import { ProtectedRoute } from "../../components/shared/protected-route";
import { Sidebar } from "../../components/shared/sidebar";
import { SkipLink } from "../../components/shared/skip-link";

/** Navigation beside (above, on small screens) the scrolling content. */
function Shell({ navigation, children }: { navigation: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden lg:flex-row">
      <SkipLink />
      {navigation}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Pages fill the middle column; the side ones are the margins */}
        <main
          id="content"
          tabIndex={-1}
          className="grid grid-cols-[minmax(1.25rem,1fr)_minmax(0,74rem)_minmax(1.25rem,1fr)] py-6 *:col-start-2 sm:grid-cols-[minmax(2rem,1fr)_minmax(0,74rem)_minmax(2rem,1fr)] sm:py-8 lg:grid-cols-[minmax(3rem,1fr)_minmax(0,74rem)_minmax(3rem,1fr)] lg:py-10 outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

/** Layout of the signed-in pages: navigation and content, behind {@link ProtectedRoute}. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute
      fallback={
        <Shell navigation={<div className="h-16 shrink-0 bg-panel lg:h-auto lg:w-64" />}>
          <PageSkeleton />
        </Shell>
      }
    >
      <Shell navigation={<Sidebar />}>{children}</Shell>
    </ProtectedRoute>
  );
}
