import CategoriesPage from "../../../components/dashboard/categories-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <CategoriesPage />
    </PageTransition>
  );
}
