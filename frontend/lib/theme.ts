/** Themes the user can choose; "system" follows the device. */
export const THEMES = ["system", "light", "dark"] as const;

export type Theme = (typeof THEMES)[number];

/**
 * Cookie with the theme of this browser, absent for "system". The server reads
 * it to render the page in the right colors from the start.
 */
export const THEME_COOKIE = "et_theme";

const ONE_YEAR_SECONDS = 365 * 24 * 3600;

/** The saved theme, "system" when there is none or it is not valid. */
export function parseTheme(value: string | undefined): Theme {
  return THEMES.find((theme) => theme === value) ?? "system";
}

/** Theme of the open page. */
export function currentTheme(): Theme {
  return parseTheme(document.documentElement.dataset.theme);
}

/** Applies a theme at once and saves it for the next pages. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const maxAge = theme === "system" ? 0 : ONE_YEAR_SECONDS;
  document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}
