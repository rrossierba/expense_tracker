import RecurringPage from "../../../components/dashboard/recurring-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.recurring);

export default function Page() {
  return (
    <PageTransition>
      <RecurringPage />
    </PageTransition>
  );
}
