"use client";

import { useState } from "react";
import { ConfirmDialog, type ConfirmOptions } from "./modal";

/**
 * Confirmation dialog of a page: `confirm(options)` opens it, and
 * `confirmDialog` must be rendered after the page's other modals, to stay on
 * top of them.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const confirmDialog = options && <ConfirmDialog {...options} onClose={() => setOptions(null)} />;
  return { confirm: setOptions, confirmDialog };
}
