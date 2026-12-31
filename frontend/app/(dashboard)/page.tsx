import DashboardPage from "../../components/dashboard/dashboard-page";
import { PageTransition } from "../../components/shared/page-transition";
import { pageTitle } from "../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.dashboard);

export default function Page() {
  return (
    <PageTransition>
      <DashboardPage />
    </PageTransition>
  );
}
