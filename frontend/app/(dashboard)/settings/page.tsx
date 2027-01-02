import SettingsPage from "../../../components/dashboard/settings-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.settings);

export default function Page() {
  return (
    <PageTransition>
      <SettingsPage />
    </PageTransition>
  );
}
