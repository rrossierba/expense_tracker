import DashboardPage from "../../components/dashboard/dashboard-page";
import { PageTransition } from "../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <DashboardPage />
    </PageTransition>
  );
}
