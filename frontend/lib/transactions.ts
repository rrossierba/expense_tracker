import type { Account } from "../types/account";
import type { Category } from "../types/category";
import type { Transaction } from "../types/transaction";
import type { Messages } from "./i18n/messages";
import { todayIn } from "./utils";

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

/** What the lists show of a transaction, recorded or still to import. */
export type Movement = Pick<
  Transaction,
  | "account_id"
  | "destination_account_id"
  | "category_id"
  | "type"
  | "amount"
  | "exchange_rate"
  | "date"
  | "payee"
  | "description"
>;

/** Texts that describe a transaction in a list. */
export interface TransactionTexts {
  /** Payee, or the destination account of a transfer. */
  title: string;
  /** Text written by the user, when the title does not show it already. */
  note: string | null;
  /** Category, or the name of the type for a transfer. */
  category: string;
  /** Source account. */
  account: string;
}

/** Texts to show for `transaction` in the language of `t`, given the user's accounts and categories by id. */
export function describeTransaction(
  transaction: Movement,
  accounts: Map<string, Account>,
  categories: Map<string, Category>,
  t: Messages
): TransactionTexts {
  const account = accounts.get(transaction.account_id)?.name ?? t.common.unknownAccount;
  const written = [transaction.payee, transaction.description].filter(Boolean);

  if (transaction.type === "TRANSFER") {
    const destination = accounts.get(transaction.destination_account_id ?? "")?.name;
    const category = t.transactionTypes.TRANSFER;
    const title = destination
      ? t.transactions.transferTo(destination)
      : (written.shift() ?? category);
    return { title, note: written.join(", ") || null, category, account };
  }
  return {
    title: written.shift() ?? t.transactions.unnamed,
    note: written.join(", ") || null,
    category: categories.get(transaction.category_id ?? "")?.name ?? t.common.uncategorized,
    account,
  };
}

/**
 * Whether `transaction` is a transfer that `accountId` receives; the account is
 * the source of every other transaction in its list.
 */
export function isIncomingTransfer(transaction: Movement, accountId: string): boolean {
  return transaction.type === "TRANSFER" && transaction.destination_account_id === accountId;
}

/**
 * Change that `transaction` makes to the balance of `accountId`, in the
 * account's currency: a transfer arrives converted with its exchange rate.
 */
export function balanceChange(transaction: Movement, accountId: string): number {
  const amount = Number(transaction.amount);
  if (isIncomingTransfer(transaction, accountId)) {
    return amount * Number(transaction.exchange_rate);
  }
  return transaction.type === "INCOME" ? amount : -amount;
}

/** Group sorted transactions by their day (YYYY-MM-DD) in `timeZone`. */
export function groupByDay(
  transactions: Transaction[],
  timeZone: string | undefined
): Array<[string, Transaction[]]> {
  const groups = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const day = todayIn(timeZone, new Date(transaction.date));
    const group = groups.get(day);
    if (group) group.push(transaction);
    else groups.set(day, [transaction]);
  }
  return [...groups];
}
