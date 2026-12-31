import { useQuery } from "@tanstack/react-query";
import type { PairRate } from "../types/exchange-rate";
import { api } from "./api-client";

/** First day accepted by the API: a year still being typed is not a date yet. */
const MIN_DAY = "2000-01-01";

/**
 * Known rate between two currencies on a YYYY-MM-DD day, to suggest for a
 * transfer. Undefined while it loads, if it is unknown or if no rate is needed.
 */
export function useKnownRate(
  base: string | undefined,
  quote: string | undefined,
  day: string
): PairRate | undefined {
  const { data } = useQuery({
    queryKey: ["exchange-rates-pair", base, quote, day],
    queryFn: () =>
      api.get<PairRate>("/exchange-rates/pair", {
        params: { base_currency: base, quote_currency: quote, on: day },
      }),
    enabled: !!base && !!quote && base !== quote && day.length === 10 && day >= MIN_DAY,
  });
  return data?.rate ? data : undefined;
}
