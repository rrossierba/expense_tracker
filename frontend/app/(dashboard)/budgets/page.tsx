import BudgetsPage from "../../../components/dashboard/budgets-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.budgets);

export default function Page() {
  return (
    <PageTransition>
      <BudgetsPage />
    </PageTransition>
  );
}
