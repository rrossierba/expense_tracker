import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "../components/providers/query-provider";
import { AuthProvider } from "../components/providers/auth-provider";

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

export const metadata: Metadata = {
  title: "Expense Tracker | Gestione Finanziaria Personale",
  description: "Traccia entrate, spese, trasferimenti e pianifica i tuoi budget personali",
};

/** Root layout: font, global styles and the query and auth providers. */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="it" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans bg-surface text-ink">
        <QueryProvider>
          <AuthProvider>{children}</AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
