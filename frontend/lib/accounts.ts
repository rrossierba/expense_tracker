import { queryOptions } from "@tanstack/react-query";
import type { Account } from "../types/account";
import type { Transaction } from "../types/transaction";
import { api } from "./api-client";

/**
 * Accounts of the user, archived ones included: their transactions stay in the
 * lists, and need their name and currency. Invalidated together with
 * `["accounts"]`.
 */
export const allAccountsQuery = queryOptions({
  queryKey: ["accounts", { includeArchived: true }],
  queryFn: () => api.get<Account[]>("/accounts", { params: { include_archived: true } }),
});

/**
 * Accounts to choose from in a form: archived ones only if `movement`, the one
 * being edited, already uses them.
 */
export function selectableAccounts(
  accounts: Account[],
  movement?: { account_id: string; destination_account_id?: string | null } | null
): Account[] {
  return accounts.filter(
    (account) =>
      !account.is_archived ||
      account.id === movement?.account_id ||
      account.id === movement?.destination_account_id
  );
}

/**
 * The most recent transaction up to now, in a list, for the account that new
 * ones start from. Invalidated together with `["transactions"]`.
 */
export const latestTransactionQuery = queryOptions({
  queryKey: ["transactions", "latest"],
  queryFn: () =>
    api.get<Transaction[]>("/transactions", {
      // Planned ones, with a date in the future, do not tell what is used now
      params: { limit: 1, end_date: new Date().toISOString() },
    }),
});

/** Account a new transaction starts from: the last used, or the first if it is archived. */
export function startingAccountId(
  accounts: Account[],
  latest: Transaction[] | undefined
): string | undefined {
  const active = selectableAccounts(accounts);
  return (active.find((account) => account.id === latest?.[0]?.account_id) ?? active[0])?.id;
}
