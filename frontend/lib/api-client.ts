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

export class ApiClientError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.data = data;
  }
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
  skipAuth?: boolean;
  authRetried?: boolean;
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

function rememberCsrfToken(response: Response): void {
  const token = response.headers.get(CSRF_HEADER);
  if (token) {
    csrfToken = token;
  }
}

export function clearCsrfToken(): void {
  csrfToken = null;
}

async function fetchCsrfToken(): Promise<string | null> {
  const response = await fetch(`${API_BASE_URL}/auth/csrf`, {
    credentials: "include",
  });
  if (!response.ok) {
    return null; // no session: login and register do not need a token
  }
  const data: { csrf_token: string } = await response.json();
  csrfToken = data.csrf_token;
  return csrfToken;
}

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
// One refresh at a time: concurrent 401s wait for the same request.
let refreshPromise: Promise<void> | null = null;

async function refreshSession(): Promise<void> {
  const token = await ensureCsrfToken();
  const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: token ? { [CSRF_HEADER]: token } : {},
  });
  rememberCsrfToken(response);

  if (!response.ok) {
    clearCsrfToken();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("auth:expired"));
    }
    throw new ApiClientError(response.status, "Session expired, please login again");
  }
}

function refreshSessionOnce(): Promise<void> {
  if (!refreshPromise) {
    refreshPromise = refreshSession().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiClient<T = unknown>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    params,
    skipAuth = false,
    authRetried = false,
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

  let response: Response;
  try {
    response = await fetch(url, config);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    throw new ApiClientError(0, message);
  }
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
    throw new ApiClientError(response.status, errorDetail, errorData);
  }

  if (response.status === 204) {
    return null as unknown as T;
  }

  return response.json();
}

// Convenience REST methods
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
};
