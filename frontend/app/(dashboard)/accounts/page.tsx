import AccountsPage from "../../../components/dashboard/accounts-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.accounts);

export default function Page() {
  return (
    <PageTransition>
      <AccountsPage />
    </PageTransition>
  );
}
