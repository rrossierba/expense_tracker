"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";
import { useI18n } from "../providers/i18n-provider";
import { FormError, dangerButtonClass, primaryButtonClass, secondaryButtonClass } from "./form-controls";

/** Selector of an open dialog whose fields were edited. */
export const UNSAVED_DIALOG = "dialog[open][data-edited]";

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  /**
   * Always ask this before closing on Escape, on the close button or on a click
   * on the backdrop, also without edits: for something shown only once.
   */
  closeWarning?: Pick<ConfirmOptions, "title" | "message" | "confirmLabel" | "cancelLabel">;
  /** Hide the page completely, not only dim it. */
  hidePage?: boolean;
  children: ReactNode;
  onClose: () => void;
}

/**
 * Dialog over a dimmed backdrop; renders nothing while `open` is false.
 *
 * It closes on Escape, on the close button and on a click on the backdrop. If
 * a field inside it was edited, these three ask before discarding the changes.
 * The browser keeps the focus inside and returns it to the element that had it
 * before the opening.
 */
export function Modal({ open, ...props }: ModalProps) {
  // The panel is mounted at every opening, so it starts with no edits
  return open ? <ModalPanel {...props} /> : null;
}

/**
 * Fades out a dialog that React has just removed: its node goes back to the
 * page, inert, for the length of the animation. The app does not wait for it.
 */
function fadeOut(dialog: HTMLDialogElement, scrollTop: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ghost = document.createElement("div");
  ghost.className = "dialog-ghost";
  ghost.inert = true;
  // No duplicated ids while it is in the page
  for (const element of [dialog, ...dialog.querySelectorAll("[id]")]) element.removeAttribute("id");
  dialog.setAttribute("open", "");
  ghost.append(dialog);
  document.body.append(ghost);
  dialog.scrollTop = scrollTop;
  setTimeout(() => ghost.remove(), 150); // as long as the animation in globals.css
}

/** Content of an open {@link Modal}. */
function ModalPanel({
  title,
  description,
  closeWarning,
  hidePage = false,
  children,
  onClose,
}: Omit<ModalProps, "open">) {
  const { t } = useI18n();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  const [edited, setEdited] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const requestClose = () => {
    if (edited || closeWarning) setConfirmDiscard(true);
    else onClose();
  };

  // A layout effect: its cleanup runs while the dialog is still in the page,
  // so close() can give the focus back
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    // Start from the control marked with data-initial-focus, or from the first of
    // the content: the browser would choose the close button, and autoFocus runs
    // before the dialog is visible
    const body = bodyRef.current;
    const first =
      body?.querySelector<HTMLElement>("[data-initial-focus]") ??
      body?.querySelector<HTMLElement>(":is(input, select, textarea, button):not(:disabled)");
    first?.focus();
    return () => {
      if (!dialog) return;
      const { scrollTop } = dialog;
      dialog.close();
      // Once React has removed it; in development it may only be remounting
      queueMicrotask(() => {
        if (!dialog.isConnected) fadeOut(dialog, scrollTop);
      });
    };
  }, []);

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={id}
        data-edited={edited || undefined}
        onKeyDown={(event) => {
          // With a select open the focus is on its options: Escape closes only that
          if (event.key !== "Escape" || event.target instanceof HTMLOptionElement) return;
          event.preventDefault();
          requestClose();
        }}
        // Other ways to dismiss it, such as the back gesture on Android
        onCancel={(event) => {
          event.preventDefault();
          requestClose();
        }}
        // Browsers may close it without asking when dismissed twice in a row
        onClose={(event) => {
          if (event.currentTarget.open) return;
          event.currentTarget.showModal();
          requestClose();
        }}
        // Selecting text and releasing outside the dialog must not close it
        onPointerDown={(event) => {
          // The press that closes an open select must not close the dialog too
          pressedBackdrop.current =
            event.target === event.currentTarget &&
            !(document.activeElement instanceof HTMLOptionElement);
        }}
        onClick={(event) => {
          if (pressedBackdrop.current && event.target === event.currentTarget) requestClose();
        }}
        className={cn(
          "mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-xl bg-surface text-ink shadow-2xl sm:my-auto sm:max-w-xl sm:rounded-xl",
          hidePage ? "backdrop:bg-panel" : "backdrop:bg-[#0b1122]/55"
        )}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 bg-surface px-6 pb-4 pt-5">
          <div>
            <h2 id={id} className="text-xl font-bold leading-snug">
              {title}
            </h2>
            {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="-mr-2.5 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-panel hover:text-ink"
            aria-label={t.common.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* Change events of the fields bubble up to here */}
        <div ref={bodyRef} className="px-6 pb-6 pt-1" onChange={() => setEdited(true)}>
          {children}
        </div>
      </dialog>
      {confirmDiscard && (
        <ConfirmDialog
          title={t.common.discardTitle}
          message={t.common.discardMessage}
          confirmLabel={t.common.discardConfirm}
          cancelLabel={t.common.discardCancel}
          {...closeWarning}
          danger
          onConfirm={() => {
            // This dialog closes first, or the focus would not get back to
            // the element that opened the form
            flushSync(() => setConfirmDiscard(false));
            onClose();
          }}
          onClose={() => setConfirmDiscard(false)}
        />
      )}
    </>
  );
}

/** What a {@link ConfirmDialog} asks and does. */
export interface ConfirmOptions {
  title: string;
  /** Consequence of the action. */
  message: string;
  /** Label of the confirm button: names the action, e.g. "Delete budget". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, for actions that lose data. */
  danger?: boolean;
  /** The action. If it returns a promise, the dialog waits and shows its error. */
  onConfirm: () => unknown;
}

/**
 * Asks to confirm an action. The cancel button comes first and takes the focus,
 * so pressing Enter right away does not confirm.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onClose,
}: ConfirmOptions & { onClose: () => void }) {
  const { t, errorMessage } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  };

  return (
    <Modal
      open
      title={title}
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <div className="space-y-5">
        <p className="text-[15px] text-muted">{message}</p>
        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className={secondaryButtonClass} disabled={pending} onClick={onClose}>
            {cancelLabel ?? t.common.cancel}
          </button>
          <button
            type="button"
            className={danger ? dangerButtonClass : primaryButtonClass}
            disabled={pending}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
