import RegisterPage from "../../../components/auth/register-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <RegisterPage />
    </PageTransition>
  );
}
