/** Languages of the app, as `User.language` in the backend. */
export const LOCALES = ["it", "en", "es"] as const;

export type Locale = (typeof LOCALES)[number];

/** Each language in its own name, so that everyone finds theirs. */
export const LOCALE_NAMES: ReadonlyArray<readonly [Locale, string]> = [
  ["it", "Italiano"],
  ["en", "English"],
  ["es", "Español"],
];

/**
 * Cookie with the language of this browser. The server reads it to render the
 * page, also before the login; the language of the account replaces it.
 */
export const LOCALE_COOKIE = "et_locale";

export function isLocale(value: string | undefined): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/**
 * The preferred language of an `Accept-Language` header among those of the
 * app. English when there is none, Italian without the header.
 */
export function negotiateLocale(header: string | null): Locale {
  if (!header) return "it";
  const preferences = header
    .split(",")
    .map((item) => {
      const [tag, ...params] = item.trim().split(";");
      const quality = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      return {
        language: tag.split("-")[0].toLowerCase(),
        quality: quality ? Number(quality.slice(2)) : 1,
      };
    })
    .filter((item) => item.quality > 0)
    .sort((a, b) => b.quality - a.quality);
  return preferences.map((item) => item.language).find(isLocale) ?? "en";
}
