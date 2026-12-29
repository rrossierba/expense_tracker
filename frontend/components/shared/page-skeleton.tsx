"use client";

import { usePathname } from "next/navigation";
import { LoadingState } from "./async-state";

/** Placeholder of the page being opened, with its shape: the blue sheet on the dashboard, a title elsewhere. */
export function PageSkeleton() {
  const pathname = usePathname();

  if (pathname === "/") {
    return (
      <>
        <div className="hero col-span-full! -mt-6 h-136 bg-surface sm:-mt-8 lg:-mt-10" />
        <div className="pt-8 lg:pt-11">
          <LoadingState shape="notes" />
        </div>
      </>
    );
  }
  return (
    <div>
      <div className="h-9 w-56 max-w-full animate-pulse rounded-md bg-panel sm:h-11" />
      <div className="mt-5">
        <LoadingState shape={pathname === "/accounts" ? "notes" : "rows"} />
      </div>
    </div>
  );
}
