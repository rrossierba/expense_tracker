"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import type {
  OccurrenceConfirmPayload,
  RecurringTransaction,
  Transaction,
} from "../../types/transaction";
import { useI18n } from "../providers/i18n-provider";
import {
  Field,
  FormError,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";

/**
 * Records the due occurrence of `item`. Its amount and day can be corrected,
 * for example for a bill that is never the same: the next ones do not change.
 */
export function OccurrenceDialog({
  item,
  name,
  currency,
  onClose,
  onConfirmed,
  onError,
}: {
  item: RecurringTransaction;
  name: string;
  currency: string | undefined;
  onClose: () => void;
  onConfirmed: () => Promise<void>;
  onError: (error: Error) => void;
}) {
  const { t, errorMessage, formatDate } = useI18n();
  const [amount, setAmount] = useState(String(item.amount));
  const [date, setDate] = useState(item.next_execution_date);

  const save = useMutation({
    mutationFn: (payload: OccurrenceConfirmPayload) =>
      api.post<Transaction>(`/recurring-transactions/${item.id}/confirm`, payload),
    onSuccess: onConfirmed,
    onError,
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      // Tells the backend which occurrence the user is looking at
      due_date: item.next_execution_date,
      amount: Number(amount),
      transaction_date: date,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t.recurring.confirmTitle}
      description={t.recurring.confirmDescription(name, formatDate(item.next_execution_date))}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={currency ? `${t.common.amount} (${currency})` : t.common.amount}
            htmlFor="occurrence-amount"
          >
            <TextInput
              id="occurrence-amount"
              required
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </Field>
          <Field label={t.recurring.confirmDate} htmlFor="occurrence-date">
            <TextInput
              id="occurrence-date"
              required
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>
        <FormError message={save.isError ? errorMessage(save.error) : null} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            type="submit"
            // Usually there is nothing to correct
            data-initial-focus
            className={primaryButtonClass}
            disabled={save.isPending}
          >
            {save.isPending ? t.common.saving : t.recurring.confirmSubmit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
