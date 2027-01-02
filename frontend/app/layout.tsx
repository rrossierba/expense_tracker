import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { QueryProvider } from "../components/providers/query-provider";
import { AuthProvider } from "../components/providers/auth-provider";
import { I18nProvider } from "../components/providers/i18n-provider";
import { NoticeProvider } from "../components/providers/notice-provider";
import { getMessages } from "../lib/i18n/messages";
import { getLocale } from "../lib/i18n/server";
import { THEME_COOKIE, parseTheme } from "../lib/theme";

// Downloaded at build time and served by the app itself: browsers never
// contact Google, and every user sees the same font regardless of what is
// installed on their machine.
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"], // the titles use a wider cut
  display: "swap",
  variable: "--font-archivo",
});

// Render every page per request: the CSP nonce set in proxy.ts changes at
// each request, and a page prerendered at build time would carry none.
export const dynamic = "force-dynamic";

/** Description of the pages and title of those without their own, in the language of the user. */
export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = getMessages(await getLocale()).meta;
  return { title: { default: title, template: "%s | Expense Tracker" }, description };
}

/** Root layout: font, theme, global styles and the language, notice, query and auth providers. */
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getLocale();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html
      lang={locale}
      data-theme={theme}
      className={`${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-surface text-ink">
        <I18nProvider initialLocale={locale}>
          <NoticeProvider>
            <QueryProvider>
              <AuthProvider>{children}</AuthProvider>
            </QueryProvider>
          </NoticeProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
