import type { ReactNode } from "react";
import { ProtectedRoute } from "../../components/shared/protected-route";
import { Sidebar } from "../../components/shared/sidebar";

/** Layout of the signed-in pages: navigation and content, behind {@link ProtectedRoute}. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute>
      <div className="flex h-dvh flex-col overflow-hidden lg:flex-row">
        <Sidebar />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <main className="mx-auto w-full max-w-7xl px-5 py-6 sm:p-8 lg:px-12 lg:py-10">
            {children}
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
