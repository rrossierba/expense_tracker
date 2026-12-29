"use client";

import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api-client";
import { LOCALE_NAMES, isLocale, type Locale } from "../../lib/i18n/config";
import type { User, UserUpdatePayload } from "../../types/auth";
import { useAuth } from "../providers/auth-provider";
import { useI18n } from "../providers/i18n-provider";
import { FormError, inputClass } from "./form-controls";

/** Shapes of each flag, on a 24×16 canvas. Drawn here: Windows has no flag emoji. */
function flagShapes(locale: Locale) {
  switch (locale) {
    case "en":
      return (
        <>
          <path fill="#012169" d="M0 0h24v16H0z" />
          <path stroke="#fff" strokeWidth="3.2" d="m0 0 24 16M24 0 0 16" />
          <path stroke="#c8102e" strokeWidth="1.2" d="m0 0 24 16M24 0 0 16" />
          <path stroke="#fff" strokeWidth="5.4" d="M12 0v16M0 8h24" />
          <path stroke="#c8102e" strokeWidth="3.2" d="M12 0v16M0 8h24" />
        </>
      );
    case "es":
      return (
        <>
          <path fill="#aa151b" d="M0 0h24v16H0z" />
          <path fill="#f1bf00" d="M0 4h24v8H0z" />
        </>
      );
    default:
      return (
        <>
          <path fill="#fff" d="M0 0h24v16H0z" />
          <path fill="#009246" d="M0 0h8v16H0z" />
          <path fill="#ce2b37" d="M16 0h8v16h-8z" />
        </>
      );
  }
}

/** Flag of the current language: a select that changes that of the account. */
export function LanguageFlag() {
  const { refreshUserProfile } = useAuth();
  const { locale, t, errorMessage } = useI18n();

  const changeLanguage = useMutation({
    mutationFn: (payload: UserUpdatePayload) => api.patch<User>("/auth/me", payload),
    // The interface follows the language of the profile
    onSuccess: refreshUserProfile,
  });

  return (
    <div>
      <div className="relative w-18">
        <select
          aria-label={t.common.language}
          title={t.common.language}
          value={locale}
          disabled={changeLanguage.isPending}
          onChange={(event) => {
            if (isLocale(event.target.value)) changeLanguage.mutate({ language: event.target.value });
          }}
          // The flag covers the name of the language, which stays for screen readers
          className={`${inputClass} mt-0! text-transparent!`}
        >
          {LOCALE_NAMES.map(([code, name]) => (
            <option key={code} value={code} lang={code} className="text-ink">
              {name}
            </option>
          ))}
        </select>
        <svg
          viewBox="0 0 24 16"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-6 -translate-y-1/2 rounded-xs ring-1 ring-line"
        >
          {flagShapes(locale)}
        </svg>
      </div>
      {changeLanguage.error && (
        <div className="mt-2">
          <FormError message={errorMessage(changeLanguage.error)} />
        </div>
      )}
    </div>
  );
}
