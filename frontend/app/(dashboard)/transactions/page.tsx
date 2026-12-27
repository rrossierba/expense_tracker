import TransactionsPage from "../../../components/dashboard/transactions-page";

/** With `?new=1` the page opens with the form for a new transaction. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  return <TransactionsPage startNew={(await searchParams).new === "1"} />;
}
