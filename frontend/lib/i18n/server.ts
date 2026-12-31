import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, isLocale, negotiateLocale, type Locale } from "./config";
import { getMessages, type Messages } from "./messages";

/** Language to render the page in: the cookie, or the preference of the browser. */
export async function getLocale(): Promise<Locale> {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(saved) ? saved : negotiateLocale((await headers()).get("accept-language"));
}

/** `generateMetadata` of a page: its own title, in the language of the user. */
export function pageTitle(title: (t: Messages) => string) {
  return async (): Promise<Metadata> => ({ title: title(getMessages(await getLocale())) });
}
