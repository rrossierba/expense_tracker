"use client";

import { useEffect, useEffectEvent, useId, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { FormError, dangerButtonClass, primaryButtonClass, secondaryButtonClass } from "./form-controls";

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
}

// Open dialogs, the topmost last: only that one reacts to Escape
const openDialogs: string[] = [];

/**
 * Dialog over a dimmed backdrop; renders nothing while `open` is false.
 *
 * It closes on Escape, on the close button and on a click on the backdrop,
 * and blocks page scrolling while open. If a field inside it was edited, these
 * three ask before discarding the changes.
 */
export function Modal({ open, ...props }: ModalProps) {
  // The panel is mounted at every opening, so it starts with no edits
  return open ? <ModalPanel {...props} /> : null;
}

/** Content of an open {@link Modal}. */
function ModalPanel({ title, description, children, onClose }: Omit<ModalProps, "open">) {
  const id = useId();
  const [edited, setEdited] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const requestClose = () => {
    if (edited) setConfirmDiscard(true);
    else onClose();
  };
  const onEscape = useEffectEvent(requestClose);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && openDialogs.at(-1) === id) onEscape();
    };
    openDialogs.push(id);
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      openDialogs.splice(openDialogs.indexOf(id), 1);
      document.removeEventListener("keydown", onKeyDown);
      if (openDialogs.length === 0) document.body.style.overflow = "";
    };
  }, [id]);

  return (
    <>
      <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
        <button
          type="button"
          aria-label="Chiudi finestra"
          className="absolute inset-0 cursor-default bg-gray-950/45 backdrop-blur-sm"
          onClick={requestClose}
        />
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby={id}
          className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:max-w-xl sm:rounded-3xl"
        >
          <div className="sticky top-0 z-10 flex items-start justify-between border-b border-gray-100 bg-white px-6 py-5">
            <div>
              <h2 id={id} className="text-lg font-bold text-gray-950">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="rounded-xl p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
              aria-label="Chiudi"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {/* Change events of the fields bubble up to here */}
          <div className="p-6" onChange={() => setEdited(true)}>
            {children}
          </div>
        </section>
      </div>
      {confirmDiscard && (
        <ConfirmDialog
          title="Chiudere senza salvare?"
          message="I dati inseriti andranno persi."
          confirmLabel="Chiudi senza salvare"
          cancelLabel="Continua a modificare"
          danger
          onConfirm={onClose}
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
  /** Label of the confirm button: names the action, e.g. "Elimina budget". */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, for actions that lose data. */
  danger?: boolean;
  /** The action. If it returns a promise, the dialog waits and shows its error. */
  onConfirm: () => unknown;
}

/**
 * Asks to confirm an action. The cancel button has the focus, so pressing
 * Enter right away does not confirm.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = "Annulla",
  danger = false,
  onConfirm,
  onClose,
}: ConfirmOptions & { onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Operazione non riuscita");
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
        <p className="text-sm text-gray-600">{message}</p>
        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" autoFocus className={secondaryButtonClass} disabled={pending} onClick={onClose}>
            {cancelLabel}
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
