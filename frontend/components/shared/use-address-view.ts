import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * State of a page that its address keeps, so it is still there after a reload
 * or when coming back. Changing it replaces the address, with no new step in
 * the history.
 *
 * `read` gives the state of a query and `pathOf` the address of a state.
 */
export function useAddressView<View>(
  read: (params: URLSearchParams) => View,
  pathOf: (view: View) => string
): [View, (view: View) => void] {
  const params = useSearchParams();
  const query = params.toString();
  const [view, setView] = useState(() => read(params));
  const [knownQuery, setKnownQuery] = useState(query);

  // The address changed: by show(), which has already set the state, or by a
  // link to this same page
  if (query !== knownQuery) {
    setKnownQuery(query);
    const next = read(params);
    if (pathOf(next) !== pathOf(view)) setView(next);
  }

  const show = useCallback(
    (next: View) => {
      setView(next);
      const path = pathOf(next);
      // A request may end after the user has gone to another page
      if (path.split("?")[0] !== window.location.pathname) return;
      window.history.replaceState(null, "", path);
    },
    [pathOf]
  );
  return [view, show];
}
