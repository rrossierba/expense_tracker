"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { loginPath } from "../../lib/next-page";
import { SessionExpiredDialog } from "../auth/session-expired-dialog";
import { useAuth } from "../providers/auth-provider";
import { RetryError } from "./async-state";

/**
 * Renders its children only for a signed-in user; otherwise redirects to
 * `/login`, which then opens the page asked for, unless the user has just
 * signed out. If the session ends while a form is being filled in, it asks to sign
 * in again over the page. Shows `fallback` while the session loads, and an error to retry if
 * the server cannot say whether there is one.
 */
export function ProtectedRoute({
  fallback,
  children,
}: {
  fallback: ReactNode;
  children: ReactNode;
}) {
  const { isAuthenticated, isLoading, hasLeft, isExpired, sessionError, retrySession } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !sessionError) {
      router.push(
        hasLeft ? "/login" : loginPath(window.location.pathname + window.location.search)
      );
    }
  }, [hasLeft, isAuthenticated, isLoading, sessionError, router]);

  if (isLoading) return <>{fallback}</>;
  if (isAuthenticated) {
    return (
      <>
        {children}
        {isExpired && <SessionExpiredDialog />}
      </>
    );
  }
  if (!sessionError) return null;
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <p className="text-lg font-bold font-stretch-[115%]">Expense Tracker</p>
      <RetryError error={sessionError} onRetry={retrySession} />
    </main>
  );
}
