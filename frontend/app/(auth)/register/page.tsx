import RegisterPage from "../../../components/auth/register-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.auth.register);

export default function Page() {
  return (
    <PageTransition>
      <RegisterPage />
    </PageTransition>
  );
}
