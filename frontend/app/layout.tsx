import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "../components/providers/query-provider";
import { AuthProvider } from "../components/providers/auth-provider";

// Downloaded at build time and served by the app itself: browsers never
// contact Google, and every user sees the same font regardless of what is
// installed on their machine.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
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
    <html lang="it" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans bg-gray-50 text-gray-900">
        <QueryProvider>
          <AuthProvider>{children}</AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
