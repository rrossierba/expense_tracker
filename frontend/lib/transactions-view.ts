import type { TransactionType } from "../types/transaction";
import { validMonth } from "./months";

/** Value of the category filter for the transactions that have none. */
export const NO_CATEGORY = "none";

export const NO_FILTERS = {
  type: "" as "" | TransactionType,
  accountId: "",
  categoryId: "",
  tagId: "",
};

/** What the page of the transactions shows; its address keeps it. */
export interface TransactionsView {
  /** YYYY-MM, or null for the current month. */
  month: string | null;
  search: string;
  filters: typeof NO_FILTERS;
}

const TYPES: TransactionType[] = ["EXPENSE", "INCOME", "TRANSFER"];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** View in the query of an address; values that are not valid are left out. */
export function readTransactionsView(params: URLSearchParams): TransactionsView {
  const idIn = (name: string) => {
    const value = params.get(name) ?? "";
    return ID.test(value) ? value : "";
  };
  return {
    month: validMonth(params.get("month")),
    search: (params.get("search") ?? "").trim().slice(0, 100),
    filters: {
      type: TYPES.find((type) => type === params.get("type")) ?? "",
      accountId: idIn("account"),
      categoryId: params.get("category") === NO_CATEGORY ? NO_CATEGORY : idIn("category"),
      tagId: idIn("tag"),
    },
  };
}

/** Address of the page of the transactions that shows `view`. */
export function transactionsPath({ month, search, filters }: Partial<TransactionsView>): string {
  const values = {
    month,
    search,
    type: filters?.type,
    account: filters?.accountId,
    category: filters?.categoryId,
    tag: filters?.tagId,
  };
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value) params.set(name, value);
  return params.size ? `/transactions?${params}` : "/transactions";
}

/**
 * Address of the expenses of a category in a month, null for the current one;
 * `categoryId` is null for those without a category.
 */
export function categoryExpensesPath(categoryId: string | null, month: string | null): string {
  return transactionsPath({
    month,
    filters: { ...NO_FILTERS, type: "EXPENSE", categoryId: categoryId ?? NO_CATEGORY },
  });
}
