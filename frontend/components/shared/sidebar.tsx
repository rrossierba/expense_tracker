"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../providers/auth-provider";
import { cn } from "../../lib/utils";
import { secondaryButtonClass } from "./form-controls";

/** Dashboard sections shown in the navigation. */
const navItems = [
  { label: "Dashboard", href: "/" },
  { label: "Movimenti", href: "/transactions" },
  { label: "Ricorrenti", href: "/recurring" },
  { label: "Conti", href: "/accounts" },
  { label: "Categorie e tag", href: "/categories" },
  { label: "Budget e risparmio", href: "/budgets" },
  { label: "Analisi", href: "/analytics" },
  { label: "Impostazioni", href: "/settings" },
];

/**
 * Navigation of the dashboard, with the current user and the logout button.
 *
 * A side column on large screens; on small ones a top bar whose button shows
 * and hides the sections, which also close on navigation.
 */
export function Sidebar() {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const { user, logout } = useAuth();

  return (
    <aside className="flex max-h-dvh shrink-0 flex-col bg-panel lg:w-56">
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
          Menu
        </button>
      </div>

      <div
        id="dashboard-menu"
        className={cn("min-h-0 flex-1 flex-col overflow-y-auto lg:flex", isOpen ? "flex" : "hidden")}
      >
        <nav aria-label="Sezioni" className="flex-1 px-4 py-1">
          <ul>
            {navItems.map((item) => {
              const isActive =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setIsOpen(false)}
                    className={cn(
                      "flex min-h-11 items-center rounded-md px-3 text-[15px] font-medium focus-visible:-outline-offset-2",
                      isActive ? "bg-surface font-semibold text-ink" : "text-muted hover:text-ink"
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
          <p className="wrap-anywhere">{user?.email || "Utente"}</p>
          <p>Valuta: {user?.base_currency || "EUR"}</p>
          <button
            type="button"
            onClick={logout}
            className="min-h-11 font-semibold text-action hover:text-action-hover"
          >
            Esci
          </button>
        </div>
      </div>
    </aside>
  );
}
