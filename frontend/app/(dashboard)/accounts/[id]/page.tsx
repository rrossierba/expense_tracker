import AccountDetailPage from "../../../../components/dashboard/account-detail-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The key starts the page afresh when moving from one account to another
  return <AccountDetailPage key={id} accountId={id} />;
}
