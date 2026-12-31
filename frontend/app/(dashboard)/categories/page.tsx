import CategoriesPage from "../../../components/dashboard/categories-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.nav.categories);

export default function Page() {
  return (
    <PageTransition>
      <CategoriesPage />
    </PageTransition>
  );
}
