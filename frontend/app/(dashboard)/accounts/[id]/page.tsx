import AccountDetailPage from "../../../../components/dashboard/account-detail-page";
import { PageTransition } from "../../../../components/shared/page-transition";
import { pageTitle } from "../../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.common.account);

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The key starts the page afresh when moving from one account to another
  return (
    <PageTransition>
      <AccountDetailPage key={id} accountId={id} />
    </PageTransition>
  );
}
