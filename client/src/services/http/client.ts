import { ApiError } from '../types';

/**
 * HTTP transport for the LUMEX backend (`server/`).
 *
 * This module is deliberately tiny: URL building, the bearer token, one
 * `request<T>()` that speaks the `/api/v1` contract from
 * `server/docs/FRONTEND_INTEGRATION.md`, and a small in-memory event log the
 * dev console page renders.
 *
 * Nothing here decides *which* calls use HTTP — that is the transport selector's
 * job (`services/http/categoriesTransport.ts`) so the mock path stays intact.
 */

export type ApiTransport = 'mock' | 'http';

/**
 * Which authentication system owns the identity.
 *
 * - `demo` (default): the IndexedDB mock, exactly as before.
 * - `backend`: `/api/v1/auth` with an HttpOnly session cookie plus the CSRF
 *   synchronizer token. There is deliberately no fallback between the two —
 *   an identity must never silently switch systems mid-session.
 */
export type AuthMode = 'demo' | 'backend';

const API_PREFIX = '/api/v1';
const DEFAULT_BASE_URL = 'http://localhost:4000';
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
  source: 'http' | 'mock-fallback';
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

/**
 * `mock` (default) keeps every screen on IndexedDB. `http` routes only the
 * slices that have a backend module through `/api/v1`, with a per-call fallback
 * to the mock when the backend cannot be reached.
 */
export function getApiTransport(): ApiTransport {
  return envValue('VITE_API_TRANSPORT').toLowerCase() === 'http' ? 'http' : 'mock';
}

/**
 * Authentication transport selector. Independent of `VITE_API_TRANSPORT`: the
 * categories slice may run on HTTP while login still runs on the demo store, or
 * vice versa. `backend` is opt-in and never silently degrades to `demo`.
 */
export function getAuthMode(): AuthMode {
  return envValue('VITE_AUTH_MODE').toLowerCase() === 'backend' ? 'backend' : 'demo';
}

export function isBackendAuthMode(): boolean {
  return getAuthMode() === 'backend';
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

export function getApiBaseUrl(): string {
  const configured = envValue('VITE_API_BASE_URL') || DEFAULT_BASE_URL;
  return configured.replace(/\/+$/, '');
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
  const url = new URL(`${getApiBaseUrl()}${API_PREFIX}${path}`);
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
 * Reads a collection the way the mock transport does — one call returning every
 * matching row — while respecting the server's per-page cap: when the caller
 * asks for more than `SERVER_PAGE_SIZE_CAP` rows, the capped pages are walked
 * until the collection is exhausted, and the combined envelope is returned with
 * the caller's own `pageSize` so its pagination maths stay unchanged.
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
  let totalPages = 1;
  let page = 1;
  // Hard stop so a miscounted `total` can never spin forever.
  for (; page <= 200; page += 1) {
    const row = await request<PageEnvelope<T>>(path, {
      ...options,
      query: { ...query, page, pageSize: SERVER_PAGE_SIZE_CAP },
    });
    items.push(...(row.items ?? []));
    total = row.total ?? items.length;
    totalPages = row.totalPages ?? 1;
    if (row.items.length === 0 || items.length >= total || page >= totalPages) break;
  }

  return {
    items,
    total,
    page: 1,
    pageSize: requested,
    totalPages: Math.max(1, Math.ceil(total / requested)),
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
 * - Non-2xx responses throw the storefront's own `ApiError` (same class the
 *   IndexedDB mock throws, so `instanceof` checks and `error.code` branches keep
 *   working).
 * - Transport-level failures (DNS, CORS, timeout, backend down) throw
 *   `ApiError(0, 'NETWORK_ERROR')` — the selector uses that to fall back to the
 *   local mock instead of breaking the page.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const url = buildApiUrl(path, options.query);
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
  // CSRF double-submit: the readable cookie is echoed on mutating requests.
  // Only backend sessions rely on it; the values are harmless otherwise.
  if (isBackendAuthMode() && UNSAFE_METHODS.has(method)) {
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
  } finally {
    clearTimeout(timeout);
  }

  // Echoed back by the CORS `exposedHeaders` configuration on the server.
  const requestId = response.headers.get('x-request-id');
  if (requestId) {
    lastRequestIdValue = requestId;
  }

  if (response.status === 204) {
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

  const text = await response.text();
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
    throw new ApiError(
      body.statusCode ?? response.status,
      body.code ?? 'INTERNAL_ERROR',
      body.message ?? `Request failed with status ${response.status}`,
      body.details,
    );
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

export function isTransportFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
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

export function recordFallback(entry: Omit<TransportLogEntry, 'id' | 'at' | 'source'>): void {
  record({ ...entry, source: 'mock-fallback' });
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
