import { Banknote, Building2, CreditCard, Landmark, TrendingUp } from "lucide-react";
import type { AccountType } from "../types/account";

/** Short name and icon of each type of account. */
export const accountTypeMeta: Record<AccountType, { label: string; icon: typeof Landmark }> = {
  CHECKING: { label: "Conto corrente", icon: Landmark },
  SAVINGS: { label: "Risparmio", icon: Building2 },
  CREDIT_CARD: { label: "Carta di credito", icon: CreditCard },
  CASH: { label: "Contanti", icon: Banknote },
  INVESTMENT: { label: "Investimenti", icon: TrendingUp },
};
