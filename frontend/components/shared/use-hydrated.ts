import { useSyncExternalStore } from "react";

const neverChanges = () => () => {};

/** False in the HTML of the server and until React handles the events of the page. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false
  );
}
