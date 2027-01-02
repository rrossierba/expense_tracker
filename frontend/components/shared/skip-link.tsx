"use client";

import { useI18n } from "../providers/i18n-provider";
import { primaryButtonClass } from "./form-controls";

/**
 * First link of a page, visible only with the focus: skips the navigation. The
 * content is the element with id `content`, which needs `tabIndex={-1}`.
 */
export function SkipLink() {
  const { t } = useI18n();
  return (
    <a
      href="#content"
      onClick={(event) => {
        // Without the anchor in the address: the router ignores such steps of
        // the history, and the back button would seem broken
        event.preventDefault();
        document.getElementById("content")?.focus();
      }}
      className={`${primaryButtonClass} fixed left-3 top-3 z-50 not-focus:sr-only`}
    >
      {t.nav.skipToContent}
    </a>
  );
}
