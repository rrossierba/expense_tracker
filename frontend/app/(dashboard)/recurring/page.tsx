import RecurringPage from "../../../components/dashboard/recurring-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <RecurringPage />
    </PageTransition>
  );
}
