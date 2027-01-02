import LoginPage from "../../../components/auth/login-page";
import { PageTransition } from "../../../components/shared/page-transition";
import { pageTitle } from "../../../lib/i18n/server";
import { nextPage } from "../../../lib/next-page";

export const generateMetadata = pageTitle((t) => t.auth.signIn);

/** After the login it opens the page in `?next=`, if it is one of this site. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  return (
    <PageTransition>
      <LoginPage destination={nextPage((await searchParams).next)} />
    </PageTransition>
  );
}
