import type { Account } from "../types/account";
import type { Category } from "../types/category";
import type { Transaction, TransactionType } from "../types/transaction";

/** Name of each type of transaction. */
export const typeLabels: Record<TransactionType, string> = {
  EXPENSE: "Uscita",
  INCOME: "Entrata",
  TRANSFER: "Trasferimento",
};

/** Queries that change when a transaction is created, edited or deleted. */
export const MOVEMENT_KEYS = [
  ["transactions"],
  ["recent-transactions"],
  ["accounts"],
  ["dashboard-summary"],
  ["dashboard-daily"],
  ["dashboard-categories"],
  ["analytics-trends"],
  ["budgets"],
];

/** Texts that describe a transaction in a list. */
export interface TransactionTexts {
  /** Payee, or the destination account of a transfer. */
  title: string;
  /** Text written by the user, when the title does not show it already. */
  note: string | null;
  /** Category, or "Trasferimento". */
  category: string;
  /** Source account. */
  account: string;
}

/** Texts to show for `transaction`, given the user's accounts and categories by id. */
export function describeTransaction(
  transaction: Transaction,
  accounts: Map<string, Account>,
  categories: Map<string, Category>
): TransactionTexts {
  const account = accounts.get(transaction.account_id)?.name ?? "Conto non disponibile";
  const written = [transaction.payee, transaction.description].filter(Boolean);

  if (transaction.type === "TRANSFER") {
    const destination = accounts.get(transaction.destination_account_id ?? "")?.name;
    const title = destination ? `Verso ${destination}` : (written.shift() ?? "Trasferimento");
    return { title, note: written.join(", ") || null, category: "Trasferimento", account };
  }
  return {
    title: written.shift() ?? "Movimento senza nome",
    note: written.join(", ") || null,
    category: categories.get(transaction.category_id ?? "")?.name ?? "Senza categoria",
    account,
  };
}
