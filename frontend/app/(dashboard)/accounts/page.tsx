import AccountsPage from "../../../components/dashboard/accounts-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <AccountsPage />
    </PageTransition>
  );
}
