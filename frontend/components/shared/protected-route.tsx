"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../providers/auth-provider";
import { RetryError } from "./async-state";

/**
 * Renders its children only for a signed-in user; otherwise redirects to
 * `/login`. Shows `fallback` while the session loads, and an error to retry if
 * the server cannot say whether there is one.
 */
export function ProtectedRoute({
  fallback,
  children,
}: {
  fallback: ReactNode;
  children: ReactNode;
}) {
  const { isAuthenticated, isLoading, sessionError, retrySession } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !sessionError) {
      router.push("/login");
    }
  }, [isAuthenticated, isLoading, sessionError, router]);

  if (isLoading) return <>{fallback}</>;
  if (isAuthenticated) return <>{children}</>;
  if (!sessionError) return null;
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <p className="text-lg font-bold font-stretch-[115%]">Expense Tracker</p>
      <RetryError error={sessionError} onRetry={retrySession} />
    </main>
  );
}
