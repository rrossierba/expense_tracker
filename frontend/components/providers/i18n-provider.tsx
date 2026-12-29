"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { errorMessage } from "../../lib/errors";
import { createFormatters } from "../../lib/format";
import { LOCALE_COOKIE, type Locale } from "../../lib/i18n/config";
import { getMessages } from "../../lib/i18n/messages";

const ONE_YEAR_SECONDS = 365 * 24 * 3600;

/** Texts, formatters and error messages in `locale`. */
function createI18n(locale: Locale) {
  const t = getMessages(locale);
  return {
    locale,
    /** Texts of the interface. */
    t,
    ...createFormatters(t),
    /** Message to show for a failed request. */
    errorMessage: (error: unknown) => errorMessage(error, t),
  };
}

/** What {@link useI18n} returns, for the functions that receive it. */
export type I18n = ReturnType<typeof createI18n> & { setLocale: (locale: Locale) => void };

const I18nContext = createContext<I18n | undefined>(undefined);

/**
 * Language of the interface: `initialLocale`, chosen by the server, until
 * `setLocale` changes it and saves it in a cookie for the next pages.
 */
export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState(initialLocale);

  const setLocale = useCallback(
    (next: Locale) => {
      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${LOCALE_COOKIE}=${next}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
      setLocaleState(next);
      if (document.documentElement.lang !== next) {
        document.documentElement.lang = next;
        router.refresh(); // the title of the page comes from the server
      }
    },
    [router]
  );

  const value = useMemo(() => ({ ...createI18n(locale), setLocale }), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Texts and formatters in the current language, of the {@link I18nProvider}.
 *
 * @throws {Error} If used outside an `I18nProvider`.
 */
export function useI18n(): I18n {
  const context = useContext(I18nContext);
  if (context === undefined) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
}
