import AnalyticsPage from "../../../components/dashboard/analytics-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.analytics);

export default function Page() {
  return (
    <PageTransition>
      <AnalyticsPage />
    </PageTransition>
  );
}
