import type { components } from "./generated";

export type AccountType = components["schemas"]["AccountType"];
export type Account = components["schemas"]["AccountResponse"];
/** Body of `POST /accounts`; fields with a server default are optional. */
export type AccountCreatePayload = Omit<
  components["schemas"]["AccountCreate"],
  "type" | "currency" | "color" | "icon" | "initial_balance"
> &
  Partial<
    Pick<
      components["schemas"]["AccountCreate"],
      "type" | "currency" | "color" | "icon" | "initial_balance"
    >
  >;
export type AccountUpdatePayload = components["schemas"]["AccountUpdate"];

