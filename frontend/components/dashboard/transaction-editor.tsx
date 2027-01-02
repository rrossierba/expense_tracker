"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { selectableAccounts } from "../../lib/accounts";
import { api } from "../../lib/api-client";
import { MOVEMENT_KEYS, describeTransaction } from "../../lib/transactions";
import { todayIn } from "../../lib/utils";
import type { Account } from "../../types/account";
import type { Category } from "../../types/category";
import type { Transaction } from "../../types/transaction";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import { useConfirm } from "../shared/use-confirm";
import { TransactionDialog } from "./transaction-dialog";

/** Form to edit or delete `transaction`, for the pages that only list a few. */
export function TransactionEditor({
  transaction,
  accounts,
  categories,
  onClose,
}: {
  transaction: Transaction;
  /** Archived ones included, as for the categories. */
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { t, formatCurrency, formatDate } = useI18n();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { confirm, confirmDialog } = useConfirm();

  const deleteTransaction = useMutation({
    mutationFn: () => api.delete(`/transactions/${transaction.id}`),
    onSuccess: async () => {
      await Promise.all(
        MOVEMENT_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      );
      onClose();
      notify(t.notices.transactionDeleted);
    },
  });

  const askDelete = () => {
    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    confirm({
      title: t.transactions.deleteTitle,
      message: t.transactions.deleteMessage(
        describeTransaction(transaction, accountsById, categoriesById, t).title,
        formatDate(todayIn(user?.timezone, new Date(transaction.date))),
        formatCurrency(transaction.amount, accountsById.get(transaction.account_id)?.currency)
      ),
      confirmLabel: t.transactions.deleteConfirm,
      danger: true,
      onConfirm: () => deleteTransaction.mutateAsync(),
    });
  };

  return (
    <>
      <TransactionDialog
        transaction={transaction}
        accounts={selectableAccounts(accounts, transaction)}
        categories={categories}
        onClose={onClose}
        onSaved={() => {
          onClose();
          notify(t.notices.transactionSaved);
        }}
        onDelete={askDelete}
      />
      {confirmDialog}
    </>
  );
}
