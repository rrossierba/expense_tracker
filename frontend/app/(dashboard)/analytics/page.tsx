import AnalyticsPage from "../../../components/dashboard/analytics-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <AnalyticsPage />
    </PageTransition>
  );
}
