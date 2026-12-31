"use client";

import { PageError } from "../components/shared/page-error";

/** Unexpected error outside the signed-in pages, or in their layout. */
export default function RootError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-md px-5 py-16">
      <PageError onRetry={retry} />
    </main>
  );
}
