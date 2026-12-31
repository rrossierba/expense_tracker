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
import { todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type { ImportPreview, ImportResult, ImportRow } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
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
  const { t, errorMessage } = useI18n();
  const base = `/accounts/${account.id}/transactions`;
  // Rows marked as duplicates that the user wants to import anyway
  const [included, setIncluded] = useState<ReadonlySet<number>>(new Set());

  const template = useMutation({
    mutationFn: () => downloadFile(`${base}/import-template`, `${t.import.templateFile}.xlsx`),
  });
  const preview = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_FILE_BYTES) throw new Error(t.import.fileTooBig);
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
      <Modal key="done" open onClose={onClose} title={t.import.doneTitle}>
        <p role="status" className="text-[15px]">
          {t.import.done(save.data.created)}
        </p>
        <div className="mt-5 flex justify-end">
          <button type="button" className={primaryButtonClass} onClick={onClose}>
            {t.common.close}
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
      title={t.import.title}
      description={t.import.description(account.name)}
    >
      <div className="space-y-5">
        <Field
          label={t.import.file}
          htmlFor="import-file"
          hint={t.import.fileHint}
        >
          <TextInput
            id="import-file"
            type="file"
            accept={`.xlsx,${XLSX_MEDIA_TYPE}`}
            disabled={preview.isPending || save.isPending}
            // Emptied, or choosing the same file again after correcting it would
            // not be a change
            onClick={(event) => {
              event.currentTarget.value = "";
              setIncluded(new Set());
              save.reset();
              preview.reset();
            }}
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
          <Download className="h-4 w-4" aria-hidden="true" /> {t.import.template}
        </button>
        <FormError message={template.error ? errorMessage(template.error) : null} />

        {preview.isPending && (
          <p role="status" className="text-[15px] text-muted">
            {t.import.reading}
          </p>
        )}
        <FormError message={preview.error ? errorMessage(preview.error) : null} />

        {preview.data && (
          <>
            {preview.data.ignored_columns.length > 0 && (
              <p className="rounded-md bg-warning/10 px-3 py-2.5 text-sm font-medium text-warning">
                {t.import.ignoredColumns(preview.data.ignored_columns.join(", "))}
              </p>
            )}
            <Section
              title={t.import.errors}
              hint={t.import.errorsHint}
              rows={errors}
              render={(row) => (
                <p className="py-2 text-[15px]">
                  <span className="font-semibold">{t.import.row(row.row)}</span>
                  <span className="block text-sm text-danger">{row.errors.join(". ")}</span>
                </p>
              )}
            />
            <Section
              title={t.import.duplicates}
              hint={t.import.duplicatesHint}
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
            <Section title={t.import.fresh} rows={fresh} render={describe} />
          </>
        )}

        <FormError message={save.error ? errorMessage(save.error) : null} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={save.isPending}
            onClick={onClose}
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={!chosen.length || save.isPending}
            onClick={() => save.mutate(chosen)}
          >
            {save.isPending ? t.import.submitting : t.import.submit(chosen.length)}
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
  const { t } = useI18n();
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
          {t.import.moreRows}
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
  const { user } = useAuth();
  const { t, formatDate, formatSigned } = useI18n();
  const { transaction } = row;
  if (!transaction) return null;
  const texts = describeTransaction(transaction, accounts, categories, t);
  const title = isIncomingTransfer(transaction, account.id)
    ? t.transactions.transferFrom(texts.account)
    : texts.title;
  return (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-4 py-2 text-[15px]">
      <span className="min-w-0 wrap-anywhere">
        <span className="font-medium">{title}</span>
        <span className="block text-sm text-muted">
          {[
            formatDate(todayIn(user?.timezone, new Date(transaction.date))),
            texts.category,
            texts.note,
          ]
            .filter(Boolean)
            .join(" · ")}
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
