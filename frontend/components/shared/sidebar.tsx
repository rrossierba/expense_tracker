"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import type { Messages } from "../../lib/i18n/messages";
import { cn } from "../../lib/utils";
import { secondaryButtonClass } from "./form-controls";
import { LanguageFlag } from "./language-flag";

/** Dashboard sections shown in the navigation. */
const getNavItems = ({ nav }: Messages) => [
  { label: nav.dashboard, href: "/" },
  { label: nav.transactions, href: "/transactions" },
  { label: nav.recurring, href: "/recurring" },
  { label: nav.accounts, href: "/accounts" },
  { label: nav.categories, href: "/categories" },
  { label: nav.budgets, href: "/budgets" },
  { label: nav.analytics, href: "/analytics" },
  { label: nav.settings, href: "/settings" },
];

/**
 * Navigation of the dashboard, with the current user, the language and the logout
 * button.
 *
 * A side column on large screens; on small ones a top bar whose button shows
 * and hides the sections, which also close on navigation.
 */
export function Sidebar() {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const items = getNavItems(t);
  const activeIndex = items.findIndex(({ href }) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href)
  );

  return (
    // The name keeps it still, and on top, while pages cross-fade
    <aside className="[view-transition-name:site-nav] flex max-h-dvh shrink-0 flex-col bg-panel lg:w-56">
      <div className="flex shrink-0 items-center justify-between px-5 py-2.5 lg:px-7 lg:pb-5 lg:pt-7">
        <Link href="/" className="py-2 text-lg font-bold font-stretch-[115%]">
          Expense Tracker
        </Link>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls="dashboard-menu"
          onClick={() => setIsOpen(!isOpen)}
          className={cn(secondaryButtonClass, "lg:hidden")}
        >
          {t.nav.menu}
        </button>
      </div>

      <div
        id="dashboard-menu"
        // Closed on small screens it has no height, and no focus either
        className={cn(
          "grid min-h-0 flex-1 transition-[grid-template-rows,visibility] duration-250 ease-soft lg:visible lg:grid-rows-[1fr]",
          isOpen ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr]"
        )}
      >
        <div className="flex min-h-0 flex-col overflow-y-auto">
          <nav aria-label={t.nav.label} className="flex-1 px-4 py-1">
            <ul className="relative">
              {activeIndex >= 0 && (
                <li
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-11 rounded-md bg-surface transition-transform duration-250 ease-soft"
                  style={{ transform: `translateY(${activeIndex * 100}%)` }}
                />
              )}
              {items.map((item, index) => {
                const isActive = index === activeIndex;

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      // The whole page, not only its placeholder: it holds no data
                      prefetch
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setIsOpen(false)}
                      className={cn(
                        "relative flex h-11 items-center whitespace-nowrap rounded-md px-3 text-[15px] font-medium transition-colors focus-visible:-outline-offset-2",
                        isActive ? "font-semibold text-ink" : "text-muted hover:text-ink"
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="px-7 pb-4 pt-6 text-sm text-muted">
            <p className="wrap-anywhere">{user?.email || t.nav.user}</p>
            <p>{t.nav.currency(user?.base_currency || "EUR")}</p>
            <div className="mt-3 flex items-start justify-between gap-3">
              <LanguageFlag />
              <button
                type="button"
                onClick={logout}
                aria-label={t.nav.logout}
                title={t.nav.logout}
                className="-mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-action hover:bg-surface hover:text-action-hover"
              >
                <LogOut className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
