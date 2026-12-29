"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../providers/auth-provider";

/**
 * Renders its children only for a signed-in user; otherwise redirects to
 * `/login`. Shows `fallback` while the session loads.
 */
export function ProtectedRoute({
  fallback,
  children,
}: {
  fallback: ReactNode;
  children: ReactNode;
}) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) return <>{fallback}</>;
  return isAuthenticated ? <>{children}</> : null;
}
