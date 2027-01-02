import TransactionsPage from "../../../components/dashboard/transactions-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.transactions);

/** With `?new=1` the page opens with the form for a new transaction. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  return (
    <PageTransition>
      <TransactionsPage startNew={(await searchParams).new === "1"} />
    </PageTransition>
  );
}
