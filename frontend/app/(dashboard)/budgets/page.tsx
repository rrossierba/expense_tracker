import BudgetsPage from "../../../components/dashboard/budgets-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <BudgetsPage />
    </PageTransition>
  );
}
