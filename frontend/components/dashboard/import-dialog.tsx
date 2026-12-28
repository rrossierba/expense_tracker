"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { api } from "../../lib/api-client";
import { MAX_FILE_BYTES, XLSX_MEDIA_TYPE, downloadFile } from "../../lib/files";
import {
  MOVEMENT_KEYS,
  balanceChange,
  describeTransaction,
  isIncomingTransfer,
} from "../../lib/transactions";
import { formatDate, formatSigned } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type { ImportPreview, ImportResult, ImportRow } from "../../types/transaction";
import {
  Field,
  FormError,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";

/** Rows of a section shown at first, and added by each "show more". */
const ROWS_STEP = 50;

/** "1 movimento", "2 movimenti". */
function countMovements(count: number) {
  return `${count} ${count === 1 ? "movimento" : "movimenti"}`;
}

interface ImportDialogProps {
  account: Account;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  onClose: () => void;
}

/**
 * Import of an Excel file into `account`: the file is read and shown first, and
 * its transactions are recorded only after a confirmation.
 */
export function ImportDialog({ account, accounts, categories, onClose }: ImportDialogProps) {
  const queryClient = useQueryClient();
  const base = `/accounts/${account.id}/transactions`;
  // Rows marked as duplicates that the user wants to import anyway
  const [included, setIncluded] = useState<ReadonlySet<number>>(new Set());

  const template = useMutation({
    mutationFn: () => downloadFile(`${base}/import-template`, "modello-movimenti.xlsx"),
  });
  const preview = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_FILE_BYTES) throw new Error("Il file supera i 2 MB.");
      return api.upload<ImportPreview>(`${base}/import/preview`, file, XLSX_MEDIA_TYPE);
    },
  });
  const save = useMutation({
    mutationFn: (rows: ImportRow[]) =>
      api.post<ImportResult>(`${base}/import`, {
        transactions: rows.map((row) => row.transaction),
      }),
    onSuccess: () =>
      Promise.all(MOVEMENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });

  const rows = preview.data?.rows ?? [];
  const errors = rows.filter((row) => row.status === "ERROR");
  const duplicates = rows.filter((row) => row.status === "DUPLICATE");
  const fresh = rows.filter((row) => row.status === "NEW");
  const chosen = rows.filter((row) => row.status === "NEW" || included.has(row.row));

  const toggle = (row: number) =>
    setIncluded((current) => {
      const next = new Set(current);
      if (!next.delete(row)) next.add(row);
      return next;
    });

  const describe = (row: ImportRow) => (
    <RowSummary row={row} account={account} accounts={accounts} categories={categories} />
  );

  if (save.isSuccess) {
    return (
      // With a key it is another dialog: this one has no edits to discard
      <Modal key="done" open onClose={onClose} title="Importazione completata">
        <p role="status" className="text-[15px]">
          {save.data.created === 1
            ? "1 movimento aggiunto al conto."
            : `${save.data.created} movimenti aggiunti al conto.`}
        </p>
        <div className="mt-5 flex justify-end">
          <button type="button" className={primaryButtonClass} onClick={onClose}>
            Chiudi
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      // Closing would hide the outcome of an import already started
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      title="Importa da Excel"
      description={`I movimenti verranno aggiunti al conto “${account.name}”.`}
    >
      <div className="space-y-5">
        <Field
          label="File Excel (.xlsx)"
          htmlFor="import-file"
          hint="Usa un file esportato dall’app oppure il modello. Prima di salvare vedrai un’anteprima."
        >
          <TextInput
            id="import-file"
            type="file"
            accept={`.xlsx,${XLSX_MEDIA_TYPE}`}
            disabled={preview.isPending || save.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              setIncluded(new Set());
              save.reset();
              if (file) preview.mutate(file);
              else preview.reset();
            }}
          />
        </Field>
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-action hover:text-action-hover disabled:opacity-60"
          disabled={template.isPending}
          onClick={() => template.mutate()}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Scarica il modello vuoto
        </button>
        <FormError message={template.error?.message ?? null} />

        {preview.isPending && (
          <p role="status" className="text-[15px] text-muted">
            Lettura del file…
          </p>
        )}
        <FormError message={preview.error?.message ?? null} />

        {preview.data && (
          <>
            {preview.data.ignored_columns.length > 0 && (
              <p className="rounded-md bg-warning/10 px-3 py-2.5 text-sm font-medium text-warning">
                Colonne ignorate: {preview.data.ignored_columns.join(", ")}
              </p>
            )}
            <Section
              title="Da correggere"
              hint="Queste righe non verranno importate."
              rows={errors}
              render={(row) => (
                <p className="py-2 text-[15px]">
                  <span className="font-semibold">Riga {row.row}</span>
                  <span className="block text-sm text-danger">{row.errors.join(". ")}</span>
                </p>
              )}
            />
            <Section
              title="Probabili duplicati"
              hint="Esclusi, perché nel conto c’è già un movimento uguale. Seleziona quelli da importare comunque."
              rows={duplicates}
              render={(row) => (
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-action"
                    disabled={save.isPending}
                    checked={included.has(row.row)}
                    onChange={() => toggle(row.row)}
                  />
                  {describe(row)}
                </label>
              )}
            />
            <Section title="Nuovi movimenti" rows={fresh} render={describe} />
          </>
        )}

        <FormError message={save.error?.message ?? null} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={save.isPending}
            onClick={onClose}
          >
            Annulla
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={!chosen.length || save.isPending}
            onClick={() => save.mutate(chosen)}
          >
            {save.isPending
              ? "Importazione…"
              : chosen.length
                ? `Importa ${countMovements(chosen.length)}`
                : "Importa"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Rows with the same outcome, a few at a time; renders nothing without rows. */
function Section({
  title,
  hint,
  rows,
  render,
}: {
  title: string;
  hint?: string;
  rows: ImportRow[];
  render: (row: ImportRow) => ReactNode;
}) {
  const [limit, setLimit] = useState(ROWS_STEP);
  if (!rows.length) return null;
  return (
    <section>
      <h3 className="font-semibold">
        {title} ({rows.length})
      </h3>
      {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {rows.slice(0, limit).map((row) => (
          <li key={row.row}>{render(row)}</li>
        ))}
      </ul>
      {rows.length > limit && (
        <button
          type="button"
          className="mt-1 min-h-11 font-semibold text-action underline"
          onClick={() => setLimit(limit + ROWS_STEP)}
        >
          Mostra altre righe
        </button>
      )}
    </section>
  );
}

/** Date, texts and amount of a row that can be imported, with its warnings. */
function RowSummary({
  row,
  account,
  accounts,
  categories,
}: {
  row: ImportRow;
  account: Account;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
}) {
  const { transaction } = row;
  if (!transaction) return null;
  const texts = describeTransaction(transaction, accounts, categories);
  const title = isIncomingTransfer(transaction, account.id) ? `Da ${texts.account}` : texts.title;
  return (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-4 py-2 text-[15px]">
      <span className="min-w-0 wrap-anywhere">
        <span className="font-medium">{title}</span>
        <span className="block text-sm text-muted">
          {[formatDate(transaction.date), texts.category, texts.note].filter(Boolean).join(" · ")}
        </span>
        {row.warnings.map((warning) => (
          <span key={warning} className="block text-sm text-warning">
            {warning}
          </span>
        ))}
      </span>
      <span className="whitespace-nowrap font-semibold tabular-nums">
        {formatSigned(balanceChange(transaction, account.id), account.currency)}
      </span>
    </span>
  );
}
