import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildContentSecurityPolicy } from "./lib/csp";

// Sets the Content-Security-Policy of every page with a fresh nonce.
// Next.js reads the nonce from the request's CSP header while rendering and
// adds it to its own scripts and styles, so pages must be rendered per
// request (see the root layout). CSP_REPORT_ONLY=true only reports violations
// in the browser console, to check a change before enforcing it.
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = buildContentSecurityPolicy(nonce, {
    isDev: process.env.NODE_ENV === "development",
    apiUrl: process.env.NEXT_PUBLIC_API_URL,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  const headerName =
    process.env.CSP_REPORT_ONLY === "true"
      ? "Content-Security-Policy-Report-Only"
      : "Content-Security-Policy";
  response.headers.set(headerName, policy);
  return response;
}

/** Paths the proxy runs on. */
export const config = {
  matcher: [
    {
      // Pages only: static files and image optimization need no policy.
      // Prefetches are skipped: their responses are not documents.
      source: "/((?!_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
