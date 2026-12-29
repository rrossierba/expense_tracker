import LoginPage from "../../../components/auth/login-page";
import { PageTransition } from "../../../components/shared/page-transition";

export default function Page() {
  return (
    <PageTransition>
      <LoginPage />
    </PageTransition>
  );
}
