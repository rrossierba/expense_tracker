import Link from "next/link";
import { primaryButtonClass } from "../components/shared/form-controls";
import { getMessages } from "../lib/i18n/messages";
import { getLocale, pageTitle } from "../lib/i18n/server";

export const generateMetadata = pageTitle((t) => t.errorPages.notFoundTitle);

/** Page for the addresses that do not exist. */
export default async function NotFound() {
  const t = getMessages(await getLocale());
  return (
    <main className="mx-auto w-full max-w-md px-5 py-16">
      <p className="text-lg font-bold font-stretch-[115%]">Expense Tracker</p>
      <h1 className="mt-9 text-3xl font-bold leading-tight tracking-tight">
        {t.errorPages.notFoundTitle}
      </h1>
      <p className="mt-2 text-muted">{t.errorPages.notFoundDescription}</p>
      <Link href="/" className={`${primaryButtonClass} mt-6 hover:bg-action-hover`}>
        {t.errorPages.backToDashboard}
      </Link>
    </main>
  );
}
