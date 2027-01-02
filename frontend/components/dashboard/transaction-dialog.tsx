"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { selectableCategories } from "../../lib/categories";
import { useKnownRate } from "../../lib/exchange-rates";
import { instantOf, localInput } from "../../lib/time-zone";
import { MOVEMENT_KEYS } from "../../lib/transactions";
import { cn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category, Tag } from "../../types/category";
import type {
  Transaction,
  TransactionCreatePayload,
  TransactionType,
  TransactionUpdatePayload,
} from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";
import { Modal } from "../shared/modal";

interface TransactionDialogProps {
  /** Transaction to edit, or null to record a new one. */
  transaction: Transaction | null;
  accounts: Account[];
  /** Account a new transaction starts from; by default the first one. */
  defaultAccountId?: string;
  /** All the categories: of the archived ones, only that of `transaction` is offered. */
  categories: Category[];
  onClose: () => void;
  /** Called with the saved transaction, once the lists are up to date. */
  onSaved: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
}

/**
 * Form to record or edit income, expenses and transfers. Its fields start from
 * `transaction` when it is mounted, so render it only while it is open.
 */
export function TransactionDialog({
  transaction,
  accounts,
  defaultAccountId,
  categories,
  onClose,
  onSaved,
  onDelete,
}: TransactionDialogProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { t, errorMessage, formatCurrency, formatDate } = useI18n();
  const currencyOf = (id: string | null | undefined) =>
    accounts.find((account) => account.id === id)?.currency;
  const [type, setType] = useState<TransactionType>(transaction?.type ?? "EXPENSE");
  const [accountId, setAccountId] = useState(
    transaction?.account_id ?? defaultAccountId ?? accounts[0]?.id ?? ""
  );
  const [destinationAccountId, setDestinationAccountId] = useState(
    transaction?.destination_account_id ?? ""
  );
  const [categoryId, setCategoryId] = useState(transaction?.category_id ?? "");
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : "");
  // Times are those of the user's time zone, as in the lists, not of the browser
  const timeZone = user?.timezone;
  const [initialDate] = useState(() =>
    localInput(transaction ? new Date(transaction.date) : new Date(), timeZone)
  );
  const [date, setDate] = useState(initialDate);
  const [payee, setPayee] = useState(transaction?.payee ?? "");
  const [description, setDescription] = useState(transaction?.description ?? "");
  const [tagIds, setTagIds] = useState(() => (transaction?.tags ?? []).map((tag) => tag.id));
  // Null until there is a rate typed or saved: the known one is then suggested
  const [typedRate, setTypedRate] = useState<string | null>(() =>
    transaction?.type === "TRANSFER" &&
    currencyOf(transaction.account_id) !== currencyOf(transaction.destination_account_id)
      ? String(Number(transaction.exchange_rate)) // Number() drops the trailing zeros
      : null
  );

  const tagsQuery = useQuery<Tag[]>({
    queryKey: ["tags"],
    queryFn: () => api.get<Tag[]>("/tags"),
  });

  const save = useMutation({
    mutationFn: (payload: TransactionUpdatePayload) =>
      transaction
        ? api.patch<Transaction>(`/transactions/${transaction.id}`, payload)
        : api.post<Transaction>("/transactions", payload as TransactionCreatePayload),
    onSuccess: async (saved) => {
      await Promise.all(
        MOVEMENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      );
      onSaved(saved);
    },
  });

  const availableCategories = selectableCategories(
    categories,
    type === "INCOME" ? "INCOME" : "EXPENSE",
    transaction?.category_id
  );

  // A transfer between accounts in different currencies needs the rate:
  // the destination receives amount × exchange rate.
  const sourceCurrency = currencyOf(accountId);
  const destinationCurrency = currencyOf(destinationAccountId);
  const needsExchangeRate =
    type === "TRANSFER" &&
    !!sourceCurrency &&
    !!destinationCurrency &&
    sourceCurrency !== destinationCurrency;
  const knownRate = useKnownRate(
    needsExchangeRate && typedRate === null ? sourceCurrency : undefined,
    destinationCurrency,
    date.slice(0, 10)
  );
  const exchangeRate = typedRate ?? (knownRate ? String(Number(knownRate.rate)) : "");
  const receivedAmount = Number(amount) * Number(exchangeRate);
  const rateHint = [
    knownRate?.rate_date &&
      t.transactionForm.suggestedRate(
        knownRate.source === "MANUAL" ? t.settings.manual : t.settings.ecb,
        formatDate(knownRate.rate_date)
      ),
    Number.isFinite(receivedAmount) &&
      receivedAmount > 0 &&
      t.transactionForm.received(formatCurrency(receivedAmount, destinationCurrency)),
  ]
    .filter(Boolean)
    .join(" · ");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      account_id: accountId,
      destination_account_id: type === "TRANSFER" ? destinationAccountId : null,
      exchange_rate: needsExchangeRate ? Number(exchangeRate) : 1,
      category_id: type === "TRANSFER" || !categoryId ? null : categoryId,
      amount: Number(amount),
      type,
      // Not converted if unchanged: it would lose the seconds, and an hour when
      // the clocks go back
      date:
        transaction && date === initialDate
          ? transaction.date
          : instantOf(date, timeZone).toISOString(),
      tag_ids: tagIds,
      payee: payee.trim() || null,
      description: description.trim() || null,
    });
  };

  return (
    <Modal open onClose={onClose} title={transaction ? t.transactionForm.editTitle : t.common.newTransaction}>
      {!accounts.length ? (
        <div className="space-y-5">
          <p className="text-[15px]">{t.transactionForm.noAccounts}</p>
          <div className="flex justify-end">
            <Link href="/accounts" className={cn(primaryButtonClass, "hover:bg-action-hover")}>
              {t.dashboard.firstAccount}
            </Link>
          </div>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="flex gap-2">
            {(["EXPENSE", "INCOME", "TRANSFER"] as TransactionType[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  if (item === type) return;
                  setType(item);
                  setCategoryId("");
                }}
                aria-pressed={type === item}
                className={`min-h-11 flex-auto rounded-md border px-2 text-sm font-semibold transition-colors ${
                  type === item
                    ? "border-action bg-action/10 text-action"
                    : "border-line text-muted hover:bg-panel"
                }`}
              >
                {/* `item` comes from a fixed list of transaction types. */}
                {/* eslint-disable-next-line security/detect-object-injection */}
                {t.transactionTypes[item]}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.common.account} htmlFor="transaction-account">
              <SelectInput
                id="transaction-account"
                required
                value={accountId}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setTypedRate(null);
                }}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} · {formatCurrency(account.current_balance, account.currency)}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={t.common.amount} htmlFor="transaction-amount">
              <TextInput
                id="transaction-amount"
                // Not when editing: on a phone it would open the keyboard
                data-initial-focus={transaction ? undefined : true}
                required
                min="0.01"
                step="0.01"
                type="number"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder={t.common.zeroAmount}
              />
            </Field>
          </div>
          {type === "TRANSFER" ? (
            <Field label={t.transactionForm.destination} htmlFor="destination-account">
              <SelectInput
                id="destination-account"
                required
                value={destinationAccountId}
                onChange={(event) => {
                  setDestinationAccountId(event.target.value);
                  setTypedRate(null);
                }}
              >
                <option value="">{t.transactionForm.selectAccount}</option>
                {accounts
                  .filter((account) => account.id !== accountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
              </SelectInput>
            </Field>
          ) : (
            <Field label={t.common.category} htmlFor="transaction-category">
              <SelectInput
                id="transaction-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">{t.common.uncategorized}</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.is_archived
                      ? t.categories.archivedName(category.name)
                      : category.name}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          {needsExchangeRate && (
            <Field
              label={t.transactionForm.exchangeRate(sourceCurrency, destinationCurrency)}
              htmlFor="transaction-exchange-rate"
              hint={rateHint || undefined}
            >
              <TextInput
                id="transaction-exchange-rate"
                required
                type="number"
                inputMode="decimal"
                min="0.0000000001"
                step="0.0000000001"
                value={exchangeRate}
                onChange={(event) => setTypedRate(event.target.value)}
              />
            </Field>
          )}
          <Field label={t.transactionForm.dateTime} htmlFor="transaction-date">
            <TextInput
              id="transaction-date"
              required
              type="datetime-local"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={type === "INCOME" ? t.transactionForm.payer : t.transactionForm.payee}
              htmlFor="transaction-payee"
            >
              <TextInput
                id="transaction-payee"
                maxLength={150}
                value={payee}
                onChange={(event) => setPayee(event.target.value)}
                placeholder={
                  type === "INCOME"
                    ? t.transactionForm.payerPlaceholder
                    : t.transactionForm.payeePlaceholder
                }
              />
            </Field>
            <Field label={t.transactionForm.note} htmlFor="transaction-description">
              <TextInput
                id="transaction-description"
                maxLength={1000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={t.transactionForm.optionalDetail}
              />
            </Field>
          </div>
          {!!tagsQuery.data?.length && (
            <fieldset>
              <legend className="text-sm font-semibold">{t.common.tags}</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {tagsQuery.data.map((tag) => (
                  <label
                    key={tag.id}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm wrap-anywhere has-checked:border-action has-checked:bg-action/10"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-action"
                      checked={tagIds.includes(tag.id)}
                      onChange={(event) =>
                        setTagIds((current) =>
                          event.target.checked
                            ? [...current, tag.id]
                            : current.filter((id) => id !== tag.id)
                        )
                      }
                    />
                    {tag.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <FormError message={save.isError ? errorMessage(save.error) : null} />
          <div className="flex flex-wrap justify-end gap-3 pt-2">
            {transaction && (
              <button
                type="button"
                className={cn(secondaryButtonClass, "mr-auto border-transparent px-2 text-danger enabled:hover:bg-danger/10")}
                disabled={save.isPending}
                onClick={() => onDelete(transaction)}
              >
                {t.common.delete}
              </button>
            )}
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              {t.common.cancel}
            </button>
            <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
              {save.isPending ? t.common.saving : t.common.save}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
