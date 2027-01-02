/** Pages that are only for who is not signed in. */
const PUBLIC_PAGES = ["/login", "/register"];

/** Address of the login that then opens `page`, a path of this site with its query. */
export function loginPath(page: string): string {
  return page === "/" ? "/login" : `/login?${new URLSearchParams({ next: page })}`;
}

/**
 * Page to open after the login, from the `next` parameter: the home unless it
 * is a path of this site. Anyone can write that parameter in a link, so an
 * address of another site must never pass.
 */
export function nextPage(next: string | string[] | undefined): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  const base = "http://site.invalid";
  let url: URL;
  try {
    // As the browser reads it: "//host" and "/\host" are other sites
    url = new URL(next, base);
  } catch {
    return "/";
  }
  // "/.//host" is of this site, but its path alone would be another one
  if (url.origin !== base || url.pathname.startsWith("//")) return "/";
  if (PUBLIC_PAGES.includes(url.pathname)) return "/";
  return url.pathname + url.search;
}
