// Content-Security-Policy of the app's pages. A fresh nonce per request lets
// the scripts and styles that Next.js renders run, and nothing else: an
// injected <script> or one loaded from another domain is blocked.

/** Origin of the API URL, or null if it is relative (same origin) or invalid. */
function apiOrigin(apiUrl: string | undefined): string | null {
  if (!apiUrl || apiUrl.startsWith("/")) {
    return null; // same origin: covered by 'self'
  }
  try {
    return new URL(apiUrl).origin;
  } catch {
    return null;
  }
}

/**
 * Content-Security-Policy header value for one page response.
 *
 * @param nonce - Fresh per request; allows the scripts and styles Next.js renders.
 * @param options - `isDev` relaxes the policy for the dev server; `apiUrl`
 *   is added to `connect-src` when the API is on another origin.
 */
export function buildContentSecurityPolicy(
  nonce: string,
  options: { isDev: boolean; apiUrl: string | undefined }
): string {
  const { isDev, apiUrl } = options;
  const api = apiOrigin(apiUrl);

  const directives = [
    "default-src 'self'",
    // 'strict-dynamic': scripts loaded by a nonced script are trusted too.
    // React uses eval only in development, for its error overlays.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // In development Next.js injects <style> tags without the nonce. With a
    // nonce in style-src browsers ignore 'unsafe-inline', so the two modes differ.
    isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    // style={{...}} props become style="" attributes in server-rendered HTML.
    // Allow attributes only: <style> elements still need the nonce.
    "style-src-attr 'unsafe-inline'",
    // data: for the two-factor QR code (an SVG data URI)
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${api ? ` ${api}` : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}
