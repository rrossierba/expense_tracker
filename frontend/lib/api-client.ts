const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

// Authentication uses HttpOnly cookies set by the backend: this code never sees
// the tokens. Every request is sent with `credentials: "include"` so the
// browser attaches the cookies.

// Endpoints where a 401 means "wrong credentials" or "no session", not an
// expired access token: never try to refresh for them.
const NO_REFRESH_ENDPOINTS = [
  "/auth/login",
  "/auth/login/2fa",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
];

/**
 * Error thrown by {@link apiClient} for network failures and non-2xx responses.
 *
 * `status` is the HTTP status (0 for network errors) and `data` the parsed
 * JSON body, if any; the message is the backend's `detail` when present.
 */
export class ApiClientError extends Error {
  status: number;
  data: unknown;
  /** Seconds to wait before trying again, from the Retry-After header of a 429 */
  retryAfter: number | null;

  constructor(
    status: number,
    message: string,
    data?: unknown,
    retryAfter: number | null = null
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.data = data;
    this.retryAfter = retryAfter;
  }
}

/**
 * Options of {@link apiClient}: `fetch` options plus query parameters.
 *
 * `params` with null, undefined or empty values are left out of the URL.
 * `skipAuth` disables the session refresh on 401; `authRetried` marks the
 * single retry after a refresh or a new CSRF token. `asBlob` returns the body
 * as a file instead of parsing it as JSON.
 */
interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
  skipAuth?: boolean;
  authRetried?: boolean;
  asBlob?: boolean;
}

/**
 * `fetch` that reports a missing answer as an {@link ApiClientError}.
 *
 * @throws {ApiClientError} With status 0 if the server cannot be reached.
 */
async function request(url: string, config: RequestInit): Promise<Response> {
  try {
    return await fetch(url, config);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    throw new ApiClientError(0, message);
  }
}

/**
 * Whether a failed request says nothing about the session: the server cannot be
 * reached, has a problem or asks to wait. Any other error refuses the session.
 */
export function isTemporaryError(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 0 || error.status === 429 || error.status >= 500)
  );
}

// --- CSRF ---------------------------------------------------------------------
// Writes authenticated by the session cookies must carry the session's CSRF
// token in this header. The backend returns it in the same header on login and
// refresh, and from GET /auth/csrf (e.g. after a page reload). It is kept in
// memory only.
const CSRF_HEADER = "X-CSRF-Token";
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
let csrfToken: string | null = null;
let csrfPromise: Promise<string | null> | null = null;

/** Store the CSRF token if the response carries one in its header. */
function rememberCsrfToken(response: Response): void {
  const token = response.headers.get(CSRF_HEADER);
  if (token) {
    csrfToken = token;
  }
}

/** Forget the CSRF token, e.g. at logout or when the session ends. */
export function clearCsrfToken(): void {
  csrfToken = null;
}

/**
 * Ask the backend for the CSRF token of the current session.
 *
 * @returns The token, or null if there is no session.
 * @throws {ApiClientError} If the server cannot answer now.
 */
async function fetchCsrfToken(): Promise<string | null> {
  const response = await request(`${API_BASE_URL}/auth/csrf`, {
    credentials: "include",
  });
  if (!response.ok) {
    const error = new ApiClientError(response.status, "An unexpected error occurred");
    if (isTemporaryError(error)) throw error;
    return null; // no session: login and register do not need a token
  }
  const data: { csrf_token: string } = await response.json();
  csrfToken = data.csrf_token;
  return csrfToken;
}

/**
 * The CSRF token in memory, or fetched once if missing; concurrent callers
 * share the same request.
 */
function ensureCsrfToken(): Promise<string | null> {
  if (csrfToken) {
    return Promise.resolve(csrfToken);
  }
  if (!csrfPromise) {
    csrfPromise = fetchCsrfToken().finally(() => {
      csrfPromise = null;
    });
  }
  return csrfPromise;
}

// --- Session refresh -------------------------------------------------------------
/** Detail of the `auth:expired` window event. */
export interface SessionExpiredDetail {
  /**
   * Set by a listener that asks the user to sign in again on the spot: the
   * requests wait, and go on if it gives true.
   */
  resumed?: Promise<boolean>;
}

// One refresh at a time: concurrent 401s wait for the same request.
let refreshPromise: Promise<void> | null = null;

/**
 * Rotate the session cookies with the refresh cookie.
 *
 * If the session is refused the CSRF token is cleared and an `auth:expired`
 * window event is dispatched, so the app returns to the login page, or asks to
 * sign in again without leaving the page (see {@link SessionExpiredDetail}). A
 * server that cannot answer leaves the session as it is.
 *
 * @throws {ApiClientError} If the session cannot be refreshed.
 */
async function refreshSession(): Promise<void> {
  const token = await ensureCsrfToken();
  const response = await request(`${API_BASE_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: token ? { [CSRF_HEADER]: token } : {},
  });
  rememberCsrfToken(response);

  if (!response.ok) {
    const error = new ApiClientError(response.status, "An unexpected error occurred");
    if (isTemporaryError(error)) throw error;
    clearCsrfToken();
    if (typeof window !== "undefined") {
      const detail: SessionExpiredDetail = {};
      window.dispatchEvent(new CustomEvent("auth:expired", { detail }));
      if (await detail.resumed) return;
    }
    throw new ApiClientError(response.status, "Session expired, please login again");
  }
}

/** Run {@link refreshSession}, sharing one request among concurrent callers. */
function refreshSessionOnce(): Promise<void> {
  if (!refreshPromise) {
    refreshPromise = refreshSession().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Call the backend API and return the parsed JSON body (null for 204), or the
 * file with `asBlob`.
 *
 * Requests carry the session cookies and, for writes, the CSRF token. On a
 * 401 the session is refreshed once and the request retried; on a 403 for
 * a stale CSRF token the token is fetched again and the request retried.
 *
 * @param endpoint - Path relative to `NEXT_PUBLIC_API_URL`, e.g. `/accounts`.
 * @throws {ApiClientError} If the request fails or the response is not 2xx.
 */
export async function apiClient<T = unknown>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    params,
    skipAuth = false,
    authRetried = false,
    asBlob = false,
    headers = {},
    ...customConfig
  } = options;

  let url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        searchParams.append(key, String(value));
      }
    });
    const queryString = searchParams.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  const method = (customConfig.method || "GET").toUpperCase();
  const csrf = UNSAFE_METHODS.has(method) ? await ensureCsrfToken() : null;
  const csrfHeaders: Record<string, string> = csrf ? { [CSRF_HEADER]: csrf } : {};

  const config: RequestInit = {
    ...customConfig,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...csrfHeaders,
      ...headers,
    },
  };

  const response = await request(url, config);
  rememberCsrfToken(response);

  // Stale CSRF token (e.g. the session changed in another tab): fetch it again once
  if (response.status === 403 && UNSAFE_METHODS.has(method) && !authRetried) {
    const detail = await response
      .clone()
      .json()
      .then((body: { detail?: unknown }) => body.detail)
      .catch(() => undefined);
    if (detail === "Missing CSRF token" || detail === "Invalid CSRF token") {
      clearCsrfToken();
      return apiClient<T>(endpoint, { ...options, authRetried: true });
    }
  }

  // Access cookie expired: rotate the session cookies once, then retry
  const path = endpoint.split("?")[0];
  if (
    response.status === 401 &&
    !skipAuth &&
    !authRetried &&
    !NO_REFRESH_ENDPOINTS.some((noRefresh) => path.endsWith(noRefresh))
  ) {
    await refreshSessionOnce();
    return apiClient<T>(endpoint, { ...options, authRetried: true });
  }

  if (!response.ok) {
    let errorDetail = "An unexpected error occurred";
    let errorData = null;
    try {
      errorData = await response.json();
      errorDetail = errorData.detail || errorDetail;
    } catch {
      // response body was not JSON
    }
    const retryAfter = Number(response.headers.get("Retry-After")) || null;
    throw new ApiClientError(response.status, errorDetail, errorData, retryAfter);
  }

  if (response.status === 204) {
    return null as unknown as T;
  }

  return asBlob ? ((await response.blob()) as T) : response.json();
}

/**
 * Shorthands of {@link apiClient} per HTTP method; request bodies are sent as
 * JSON, except the file of `upload`.
 */
export const api = {
  get: <T = unknown>(endpoint: string, options?: RequestOptions) =>
    apiClient<T>(endpoint, { ...options, method: "GET" }),

  post: <T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiClient<T>(endpoint, {
      ...options,
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  patch: <T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiClient<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  put: <T = unknown>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiClient<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  delete: <T = unknown>(endpoint: string, options?: RequestOptions) =>
    apiClient<T>(endpoint, { ...options, method: "DELETE" }),

  /** Get a file. */
  download: (endpoint: string) => apiClient<Blob>(endpoint, { method: "GET", asBlob: true }),

  /** Send a file as the request body. */
  upload: <T = unknown>(endpoint: string, file: Blob, contentType: string) =>
    apiClient<T>(endpoint, {
      method: "POST",
      body: file,
      headers: { "Content-Type": contentType },
    }),
};
