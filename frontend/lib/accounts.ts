import { queryOptions } from "@tanstack/react-query";
import type { Account } from "../types/account";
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
