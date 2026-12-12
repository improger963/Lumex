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

const API_PREFIX = '/api/v1';
const DEFAULT_BASE_URL = 'http://localhost:4000';
const DEFAULT_TIMEOUT_MS = 8_000;
const SESSION_STORAGE_KEY = 'lumex.backend-session';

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

export function getApiBaseUrl(): string {
  const configured = envValue('VITE_API_BASE_URL') || DEFAULT_BASE_URL;
  return configured.replace(/\/+$/, '');
}

export function buildApiUrl(path: string, query?: Record<string, unknown>): string {
  const url = new URL(`${getApiBaseUrl()}${API_PREFIX}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

// -----------------------------------------------------------------------------
// Backend session (separate from the storefront's own mock auth store)
// -----------------------------------------------------------------------------

export function readBackendSession(): BackendSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BackendSession>;
    if (typeof parsed.token !== 'string' || parsed.token === '') return null;
    if (typeof parsed.expiresAt === 'string' && Date.parse(parsed.expiresAt) <= Date.now()) {
      return null;
    }
    return parsed as BackendSession;
  } catch {
    return null;
  }
}

export function saveBackendSession(session: BackendSession): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage may be unavailable (private mode); the in-memory token still works.
  }
  inMemoryToken = session.token;
}

export function clearBackendSession(): void {
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
  inMemoryToken = null;
}

let inMemoryToken: string | null = null;

export function getBackendToken(): string | null {
  return inMemoryToken ?? readBackendSession()?.token ?? null;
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
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const token = options.anonymous ? null : getBackendToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      mode: 'cors',
      credentials: 'omit',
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
