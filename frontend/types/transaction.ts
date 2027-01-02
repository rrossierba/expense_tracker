import type { components } from "./generated";

export type TransactionType = components["schemas"]["TransactionType"];
export type RecurrenceFrequency =
  components["schemas"]["RecurrenceFrequency"];
export type Transaction = components["schemas"]["TransactionResponse"];
/** Body of `POST /transactions`; fields with a server default are optional. */
export type TransactionCreatePayload = Omit<
  components["schemas"]["TransactionCreate"],
  "exchange_rate" | "type" | "is_cleared" | "tag_ids"
> &
  Partial<
    Pick<
      components["schemas"]["TransactionCreate"],
      "exchange_rate" | "type" | "is_cleared" | "tag_ids"
    >
  >;
export type TransactionTotals =
  components["schemas"]["TransactionTotalsResponse"];
export type TransactionUpdatePayload =
  components["schemas"]["TransactionUpdate"];

/** Query parameters of `GET /transactions`. */
export interface TransactionFilterParams {
  start_date?: string;
  end_date?: string;
  account_id?: string;
  category_id?: string;
  uncategorized?: boolean;
  tag_id?: string;
  tx_type?: TransactionType;
  search?: string;
  limit?: number;
  offset?: number;
}

export type RecurringTransaction =
  components["schemas"]["RecurringTransactionResponse"];
/** Body of `POST /recurring-transactions`; `auto_create` defaults to false. */
export type RecurringTransactionCreatePayload = Omit<
  components["schemas"]["RecurringTransactionCreate"],
  "auto_create"
> &
  Partial<
    Pick<components["schemas"]["RecurringTransactionCreate"], "auto_create">
  >;
/** Body of `POST /recurring-transactions/{id}/skip`. */
export type OccurrencePayload = components["schemas"]["OccurrenceAction"];
/** Body of `POST /recurring-transactions/{id}/confirm`. */
export type OccurrenceConfirmPayload = components["schemas"]["OccurrenceConfirm"];
export type RecurringTransactionUpdatePayload =
  components["schemas"]["RecurringTransactionUpdate"];

export type ImportPreview = components["schemas"]["ImportPreview"];
export type ImportRow = components["schemas"]["ImportRow"];
export type ImportResult = components["schemas"]["ImportResult"];
