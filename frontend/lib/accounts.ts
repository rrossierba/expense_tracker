import { Banknote, Building2, CreditCard, Landmark, TrendingUp } from "lucide-react";
import type { AccountType } from "../types/account";

/** Icon of each type of account. */
export const accountTypeIcons: Record<AccountType, typeof Landmark> = {
  CHECKING: Landmark,
  SAVINGS: Building2,
  CREDIT_CARD: CreditCard,
  CASH: Banknote,
  INVESTMENT: TrendingUp,
};
