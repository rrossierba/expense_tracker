import SettingsPage from "../../../components/dashboard/settings-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <SettingsPage />
    </PageTransition>
  );
}
