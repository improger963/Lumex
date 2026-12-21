import { ApiError } from '../types';

/**
 * HTTP transport for the LUMEX backend (`server/`).
 *
 * This module is deliberately tiny: URL building, the bearer token, one
 * `request<T>()` that speaks the `/api/v1` contract from
 * `server/docs/FRONTEND_INTEGRATION.md`, and a small in-memory event log the
 * dev console page renders.
 *
 * HTTP is the only business-data transport: there is no mock/demo selector and
 * no fallback — a failing backend call surfaces as an error state.
 */

const API_PREFIX = '/api/v1';
// Audit F02: the base contract is an ORIGIN (or empty for same-origin). The
// SPA and the API share one nginx origin in production, so the shipped default
// is same-origin; dev points VITE_API_BASE_URL at http://localhost:8000.
const DEFAULT_BASE_URL = '';
const DEFAULT_TIMEOUT_MS = 8_000;
/** Key used by earlier builds; purged because it held a bearer token. */
const LEGACY_SESSION_STORAGE_KEY = 'lumex.backend-session';
const DEFAULT_CSRF_COOKIE = 'lumex_csrf';
const DEFAULT_CSRF_HEADER = 'x-csrf-token';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface BackendUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: 'admin' | 'manager' | 'customer';
  blocked?: boolean;
}

export interface BackendSession {
  token: string;
  expiresAt: string;
  user: BackendUser;
}

export interface TransportLogEntry {
  id: string;
  at: number;
  method: string;
  path: string;
  status: number | null;
  durationMs: number;
  requestId: string | null;
  code?: string;
  source: 'http';
}

const transportListeners = new Set<(entry: TransportLogEntry) => void>();
const transportLog: TransportLogEntry[] = [];
let lastRequestIdValue: string | null = null;

function envValue(key: string): string {
  try {
    const env = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env;
    const value = env?.[key];
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

/** Cookie that carries the readable CSRF synchronizer token. */
export function getCsrfCookieName(): string {
  return envValue('VITE_CSRF_COOKIE_NAME') || DEFAULT_CSRF_COOKIE;
}

/** Header the CSRF guard expects on every unsafe request. */
export function getCsrfHeaderName(): string {
  return envValue('VITE_CSRF_HEADER_NAME') || DEFAULT_CSRF_HEADER;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const entry = part.trim();
    if (!entry.startsWith(prefix)) continue;
    const raw = entry.slice(prefix.length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * The readable CSRF synchronizer value, or null when the cookie has not been
 * issued yet. Cookies are scoped to the host, not the port, so the value the
 * API sets on `localhost:8000` is readable here on the SPA origin too.
 *
 * Consumers that talk to a route outside the `/api/v1` group need this directly:
 * `POST /broadcasting/auth` sits in Laravel's `web` middleware group, whose
 * `ValidateCsrfToken` only reads the `X-CSRF-TOKEN` header or `_token` — never
 * the `x-csrf-token` double-submit name configured for the API group.
 */
export function getCsrfToken(): string | null {
  return readCookie(getCsrfCookieName());
}

/**
 * Audit F02 — pure base normalization. The configured base is an ORIGIN or
 * empty (same-origin); a value that already carries the API prefix is trimmed
 * so `buildApiUrl` appends the prefix exactly once. Exported for contract tests.
 */
export function normalizeApiBase(configured: string): string {
  const base = configured.trim().replace(/\/+$/, '');
  return base.endsWith(API_PREFIX)
    ? base.slice(0, -API_PREFIX.length).replace(/\/+$/, '')
    : base;
}

export function getApiBaseUrl(): string {
  return normalizeApiBase(envValue('VITE_API_BASE_URL') || DEFAULT_BASE_URL);
}

/**
 * Server pagination cap (`config('lumex.pagination.max_per_page')`). The backend
 * rejects or clamps any `pageSize` above it, so a bulk read that asks for more
 * must be served as several capped pages instead of one oversized request.
 */
export const SERVER_PAGE_SIZE_CAP = 100;

/** The shared list envelope every `/api/v1` collection endpoint answers with. */
export interface PageEnvelope<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Builds an absolute `/api/v1` URL.
 *
 * Array values become repeated `key[]` parameters, because that is the shape the
 * backend contract uses (`brandId[]`, `categoryIds[]`, `ids[]`) and `set()` would
 * collapse a filter list into a single comma-joined string the server then
 * rejects as a non-integer. Empty arrays and blank values are dropped so an
 * unfiltered request stays free of noise keys.
 *
 * Booleans travel as `1`/`0`: Laravel's `boolean` validation rule accepts those
 * but rejects the literal strings `true`/`false`, so emitting them verbatim
 * would turn every `?inStock=true` filter into a 422.
 */
export function buildApiUrl(path: string, query?: Record<string, unknown>): string {
  // Audit F02: a same-origin (empty) base resolves against the browser origin
  // instead of throwing on a relative URL; an absolute origin is used verbatim.
  const fallbackOrigin = typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'http://localhost';
  const url = new URL(`${getApiBaseUrl()}${API_PREFIX}${path}`, fallbackOrigin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      const name = key.endsWith('[]') ? key : `${key}[]`;
      for (const entry of value) {
        if (entry !== undefined && entry !== null && entry !== '') {
          url.searchParams.append(name, String(entry));
        }
      }
      continue;
    }
    url.searchParams.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
  }
  return url.toString();
}

/**
 * Walks capped pages for genuine full-data operations only — admin consoles
 * that must hold every row at once. Paginated screens use real server pages
 * instead (audit F32); reaching for this helper there re-introduces the bulk
 * walk it exists to remove.
 *
 * When the caller asks for more than `SERVER_PAGE_SIZE_CAP` rows, the capped
 * pages are walked until the collection is exhausted. The merged envelope
 * reports the server's real totals at the capped page size — it never claims
 * to be a single server page.
 *
 * Requests at or below the cap pass straight through untouched.
 */
export async function requestAllPages<T>(
  path: string,
  query?: Record<string, unknown>,
  options: RequestOptions = {},
): Promise<PageEnvelope<T>> {
  const requested = Number(query?.pageSize ?? 0);
  if (!(requested > SERVER_PAGE_SIZE_CAP)) {
    return request<PageEnvelope<T>>(path, { ...options, query });
  }

  const items: T[] = [];
  let total = 0;
  let page = 1;
  // Hard stop so a miscounted `total` can never spin forever.
  for (; page <= 200; page += 1) {
    const row = await request<PageEnvelope<T>>(path, {
      ...options,
      query: { ...query, page, pageSize: SERVER_PAGE_SIZE_CAP },
    });
    items.push(...(row.items ?? []));
    total = row.total ?? items.length;
    if (row.items.length === 0 || items.length >= total) break;
  }

  return {
    items,
    total,
    page: 1,
    pageSize: SERVER_PAGE_SIZE_CAP,
    totalPages: Math.max(1, Math.ceil(total / SERVER_PAGE_SIZE_CAP)),
  };
}

// -----------------------------------------------------------------------------
// Backend session (dev console only; never persisted)
// -----------------------------------------------------------------------------

/**
 * The storefront authenticates with the HttpOnly session cookie, so no token
 * needs to live in JavaScript. This in-memory session exists purely for the
 * `/dev/backend-sync` console, which exercises the bearer path by hand; it is
 * intentionally not written to storage (no credential in localStorage).
 */
let inMemorySession: BackendSession | null = null;
let inMemoryToken: string | null = null;

// Earlier builds stored the token; remove it from returning browsers.
if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Storage may be unavailable (private mode) — nothing to purge.
  }
}

export function readBackendSession(): BackendSession | null {
  if (!inMemorySession) return null;
  if (Date.parse(inMemorySession.expiresAt) <= Date.now()) {
    inMemorySession = null;
    inMemoryToken = null;
    return null;
  }
  return inMemorySession;
}

export function saveBackendSession(session: BackendSession): void {
  inMemorySession = session;
  inMemoryToken = session.token;
}

export function clearBackendSession(): void {
  inMemorySession = null;
  inMemoryToken = null;
}

export function getBackendToken(): string | null {
  return inMemoryToken;
}

// -----------------------------------------------------------------------------
// Request
// -----------------------------------------------------------------------------

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, unknown>;
  timeoutMs?: number;
  /** Skip the Authorization header (public reads). */
  anonymous?: boolean;
}

export const MAX_QUERY_RETRY_AFTER_MS = 60_000;

/**
 * Status classification (BUG-016).
 *
 * A transport failure and a server fault look identical to a UI that only asks
 * "did the request throw?", but they demand different messages: one means the
 * browser has no connection, the other means the backend answered and lost. The
 * cache policy, the global banner and the page error states all read these two
 * helpers so the distinction cannot drift between them.
 */
export function isTransportFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

export function isServerError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 500;
}

/**
 * `INTERNAL_ERROR · 35fc86f4` — the machine code plus the short `x-request-id`
 * form an operator quotes in a bug report. It is the only handle that ties a UI
 * error back to the server log entry, so error states render it verbatim
 * instead of substituting a generic "try again" (BUG-016).
 */
export function apiErrorReference(error: unknown, fallbackRequestId?: string | null): string | null {
  if (!(error instanceof ApiError)) return null;
  const requestId = error.requestId ?? fallbackRequestId ?? null;
  return [error.code, requestId?.slice(0, 8)].filter(Boolean).join(' · ');
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

/**
 * Query retry policy (BUG-016).
 *
 * Only a request that never produced an HTTP answer is worth a second attempt:
 * a transport failure (offline, DNS, CORS, timeout) is genuinely transient.
 * A 5xx is the opposite — the server answered decisively, and for a deterministic
 * fault (bad schema, broken serialization) an immediate retry only multiplies the
 * load on a failing endpoint while the operator watches a spinner. 5xx therefore
 * surfaces as a query error instead of being retried.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (!(error instanceof ApiError)) return true;
  if (error.status >= 500) return false;
  if (error.status === 429) {
    return (error.retryAfterMs ?? 1000) <= MAX_QUERY_RETRY_AFTER_MS;
  }
  return error.status === 0;
}

export function queryRetryDelay(attempt: number, error: unknown): number {
  if (error instanceof ApiError && error.status === 429) {
    return Math.max(1000, error.retryAfterMs ?? 1000);
  }
  return Math.min(1000 * 2 ** attempt, 5000);
}

// Re-mounts and invalidations must not bypass a server's rate-limit cooldown.
const rateLimitCooldowns = new Map<string, { until: number; error: ApiError }>();

interface ErrorBody {
  statusCode?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

/**
 * Calls the backend and returns the parsed JSON body.
 *
 * - Non-2xx responses throw the storefront's own `ApiError` (`instanceof`
 *   checks and `error.code` branches rely on it).
 * - Transport-level failures (DNS, CORS, timeout, backend down) throw
 *   `ApiError(0, 'NETWORK_ERROR')` so callers can render their error state
 *   instead of breaking the page.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const url = buildApiUrl(path, options.query);
  const cooldownKey = `${getApiBaseUrl()}:${path}`;
  const cooldown = rateLimitCooldowns.get(cooldownKey);
  if (cooldown && cooldown.until > Date.now()) {
    throw new ApiError(429, cooldown.error.code, cooldown.error.message,
      cooldown.error.details, cooldown.until - Date.now());
  }
  rateLimitCooldowns.delete(cooldownKey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();

  const headers: Record<string, string> = { Accept: 'application/json' };
  // Multipart uploads (price/product import) must not carry an explicit
  // JSON content-type or a stringified body — the browser sets the boundary.
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body !== undefined && !isForm) {
    headers['Content-Type'] = 'application/json';
  }
  const token = options.anonymous ? null : getBackendToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  // CSRF double-submit: the readable cookie is echoed on every mutating request.
  if (UNSAFE_METHODS.has(method)) {
    const csrf = readCookie(getCsrfCookieName());
    if (csrf) headers[getCsrfHeaderName()] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
      signal: controller.signal,
      mode: 'cors',
      // Cookies carry the session; the server CORS allowlist echoes the origin
      // and enables credentials.
      credentials: 'include',
    });
  } catch (error) {
    clearTimeout(timeout);
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    record({
      method,
      path,
      status: null,
      durationMs: Date.now() - startedAt,
      requestId: null,
      code: aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
      source: 'http',
    });
    throw new ApiError(
      0,
      aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
      aborted
        ? `Request to ${path} timed out`
        : `Cannot reach the LUMEX backend at ${getApiBaseUrl()}`,
    );
  }

  // Echoed back by the CORS `exposedHeaders` configuration on the server.
  const requestId = response.headers.get('x-request-id');
  if (requestId) {
    lastRequestIdValue = requestId;
  }

  if (response.status === 204) {
    clearTimeout(timeout);
    record({
      method,
      path,
      status: response.status,
      durationMs: Date.now() - startedAt,
      requestId,
      source: 'http',
    });
    return undefined as T;
  }

  let text: string;
  try {
    text = await Promise.race([
      response.text(),
      new Promise<never>((_, reject) => {
        const onAbort = () => reject(new DOMException('Request timed out', 'AbortError'));
        if (controller.signal.aborted) onAbort();
        else controller.signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } catch {
    const code = controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR';
    record({ method, path, status: null, durationMs: Date.now() - startedAt, requestId, code, source: 'http' });
    throw new ApiError(0, code, `Cannot read the backend response for ${path}`);
  } finally {
    clearTimeout(timeout);
  }
  let payload: unknown = null;
  if (text !== '') {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const body = (payload ?? {}) as ErrorBody;
    record({
      method,
      path,
      status: response.status,
      durationMs: Date.now() - startedAt,
      requestId: requestId ?? body.requestId ?? null,
      code: body.code,
      source: 'http',
    });
    const retryAfterMs = response.status === 429
      ? parseRetryAfter(response.headers.get('Retry-After')) ?? 1000
      : undefined;
    const error = new ApiError(
      response.status,
      body.code ?? 'INTERNAL_ERROR',
      body.message ?? `Request failed with status ${response.status}`,
      body.details,
      retryAfterMs,
      requestId ?? body.requestId ?? undefined,
    );
    if (retryAfterMs !== undefined) {
      rateLimitCooldowns.set(cooldownKey, { until: Date.now() + retryAfterMs, error });
    }
    throw error;
  }

  record({
    method,
    path,
    status: response.status,
    durationMs: Date.now() - startedAt,
    requestId,
    source: 'http',
  });
  return payload as T;
}

// -----------------------------------------------------------------------------
// Dev console surface (used by /dev/backend-sync)
// -----------------------------------------------------------------------------

export function getLastRequestId(): string | null {
  return lastRequestIdValue;
}

export function getTransportLog(): readonly TransportLogEntry[] {
  return transportLog;
}

export function subscribeTransportLog(listener: (entry: TransportLogEntry) => void): () => void {
  transportListeners.add(listener);
  return () => {
    transportListeners.delete(listener);
  };
}

function record(entry: Omit<TransportLogEntry, 'id' | 'at'>): void {
  const complete: TransportLogEntry = {
    ...entry,
    id: `${entry.method}:${entry.path}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
  };
  transportLog.push(complete);
  if (transportLog.length > 40) transportLog.shift();
  for (const listener of transportListeners) {
    try {
      listener(complete);
    } catch {
      // A dev-console listener must never break a request.
    }
  }
}
