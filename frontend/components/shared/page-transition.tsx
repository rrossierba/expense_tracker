import { ViewTransition, type ReactNode } from "react";

/**
 * Content of a page, cross-faded with that of the page it replaces. It goes in
 * each `page.tsx`: a layout stays mounted and would not animate.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      {children}
    </ViewTransition>
  );
}
