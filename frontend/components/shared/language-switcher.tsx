"use client";

import { useMutation } from "@tanstack/react-query";
import { Languages } from "lucide-react";
import { api } from "../../lib/api-client";
import { LOCALE_NAMES, isLocale } from "../../lib/i18n/config";
import type { User, UserUpdatePayload } from "../../types/auth";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { FormError } from "./form-controls";

/** Row of the sidebar footer: the same look for the language and the logout. */
export const sidebarActionClass =
  "flex h-11 w-full items-center rounded-md px-3 text-[15px] font-medium transition-colors hover:bg-surface focus-visible:-outline-offset-2";

/** Current language, as a row of the sidebar: a select that changes that of the account. */
export function LanguageSwitcher() {
  const { refreshUserProfile } = useAuth();
  const { locale, t, errorMessage } = useI18n();

  const changeLanguage = useMutation({
    mutationFn: (payload: UserUpdatePayload) => api.patch<User>("/auth/me", payload),
    // The interface follows the language of the profile
    onSuccess: refreshUserProfile,
  });

  return (
    <div>
      <div className="relative text-muted hover:text-ink">
        <select
          aria-label={t.common.language}
          value={locale}
          disabled={changeLanguage.isPending}
          onChange={(event) => {
            if (isLocale(event.target.value)) changeLanguage.mutate({ language: event.target.value });
          }}
          className={`${sidebarActionClass} pl-11`}
        >
          {LOCALE_NAMES.map(([code, name]) => (
            <option key={code} value={code} lang={code} className="text-ink">
              {name}
            </option>
          ))}
        </select>
        <Languages
          className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2"
          aria-hidden="true"
        />
      </div>
      {changeLanguage.error && (
        <div className="mt-2">
          <FormError message={errorMessage(changeLanguage.error)} />
        </div>
      )}
    </div>
  );
}
