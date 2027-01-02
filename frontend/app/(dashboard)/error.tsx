"use client";

import { PageError } from "../../components/shared/page-error";

/** Unexpected error in a signed-in page: the navigation stays. */
export default function DashboardError({ retry }: { retry: () => void }) {
  return <PageError onRetry={retry} />;
}
