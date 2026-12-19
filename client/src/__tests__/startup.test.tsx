import { StrictMode, useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../providers';
import { useAdminStoreSettings, useStoreSettings } from '../hooks/useStoreSettings';
import { useWishlist } from '../hooks/useCommerce';
import { useLogin, useLogout } from '../hooks/useAuth';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import { restoreSession } from '../services/authApi';
import { parseRetryAfter, queryRetryDelay, request, shouldRetryQuery } from '../services/http/client';
import { ApiError, type User } from '../services/types';
import { useAuthStore } from '../store/authStore';
import { getGuestWishlistOwnerKey, useWishlistStore } from '../store/wishlistStore';

const realtime = vi.hoisted(() => ({
  attachQueryClient: vi.fn(), setSessionResolver: vi.fn(), start: vi.fn(),
  stop: vi.fn(), syncSubscriptions: vi.fn(),
}));
vi.mock('../services/realtime', () => ({ getRealtimeClient: () => realtime }));

const user: User = {
  id: 'startup-user', name: 'Customer', email: 'customer@example.test',
  phone: '', role: 'customer', createdAt: '2026-01-01T00:00:00Z',
};
const wireUser = { ...user, roles: ['customer'], blocked: false, emailVerified: true, lastLoginAt: null };
const settings = { storeName: { hy: 'LUMEX', ru: 'LUMEX' } };
let capturedClient: QueryClient | undefined;
let mounts = 0;

function Probe({ wishlist = false }: { wishlist?: boolean }) {
  capturedClient = useQueryClient();
  useEffect(() => { mounts += 1; }, []);
  return <div>Storefront ready{wishlist && <WishlistProbe />}</div>;
}
function WishlistProbe() {
  const { hydrated } = useWishlist();
  return <span>{hydrated ? 'Wishlist settled' : 'Wishlist pending'}</span>;
}
function response(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), { status, headers });
}
function installFetch(authStatus = 401) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/auth/me')) return authStatus === 200
      ? response({ user: wireUser, permissions: [] })
      : response({ code: 'UNAUTHENTICATED' }, authStatus);
    if (path.endsWith('/wishlist')) return response({ items: [] });
    if (path.endsWith('/settings')) return response(settings);
    return response({});
  });
}
function requestsTo(spy: ReturnType<typeof installFetch>, suffix: string) {
  return spy.mock.calls.filter(([url]) => new URL(String(url)).pathname.endsWith(suffix));
}

beforeEach(() => {
  mounts = 0;
  capturedClient = undefined;
  useAuthStore.setState({ user: null, role: null, token: null, permissions: null, sessionStatus: 'pending' });
  useWishlistStore.setState({ ownerKey: getGuestWishlistOwnerKey(), hydrated: false, items: [] });
});
afterEach(() => {
  cleanup();
  capturedClient?.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('startup and request-loop regressions (F31)', () => {
  it('renders guests through StrictMode with one auth request and no admin settings requests', async () => {
    const fetch = installFetch();
    const view = render(<StrictMode><Providers><Probe wishlist /></Providers></StrictMode>);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    await screen.findByText('Wishlist settled');
    expect(useAuthStore.getState().sessionStatus).toBe('anonymous');
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(requestsTo(fetch, '/admin/settings')).toHaveLength(0);
    expect(requestsTo(fetch, '/settings')).toHaveLength(1);
    expect(requestsTo(fetch, '/wishlist')).toHaveLength(1);
    view.rerender(<StrictMode><Providers><Probe wishlist /></Providers></StrictMode>);
    await act(async () => {});
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(requestsTo(fetch, '/wishlist')).toHaveLength(1);
  });

  it('never gates or remounts routes when optional startup data hangs or refetches', async () => {
    installFetch();
    vi.spyOn(api, 'getPublicSiteContent').mockImplementation(() => new Promise(() => {}));
    const read = vi.spyOn(api, 'getPublicSettings').mockResolvedValue(settings as Awaited<ReturnType<typeof api.getPublicSettings>>);
    render(<Providers><Probe /></Providers>);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    read.mockImplementation(() => new Promise(() => {}));
    act(() => { void capturedClient!.invalidateQueries({ queryKey: queryKeys.storeSettings }); });
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it('opens for authenticated customers using only the public settings projection', async () => {
    const fetch = installFetch(200);
    render(<Providers><Probe wishlist /></Providers>);
    await screen.findByText('Wishlist settled');
    expect(useAuthStore.getState().user?.id).toBe(user.id);
    expect(useAuthStore.getState().permissions).toEqual([]);
    expect(requestsTo(fetch, '/admin/settings')).toHaveLength(0);
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
  });

  it.each([401, 403])('settles startup after auth %s without retries', async (status) => {
    const fetch = installFetch(status);
    render(<Providers><Probe /></Providers>);
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
  });

  it('settles rate-limited authentication without an automatic retry', async () => {
    installFetch();
    const restore = vi.spyOn(api, 'restoreSession').mockRejectedValue(new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 5000));
    render(<Providers><Probe /></Providers>);
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
  });

  it('deduplicates concurrent session restoration including facade me', async () => {
    const fetch = installFetch();
    expect(await Promise.all([restoreSession(), restoreSession(), api.me()])).toEqual([null, null, null]);
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
  });

  it('does not let a late anonymous boot response undo a newer login', async () => {
    let finish!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const boot = restoreSession();
    useAuthStore.getState().setAuth(user, '', []);
    finish(response({}, 401));
    expect(await boot).toEqual({ user, permissions: [] });
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it('does not restore a logged-out identity from an in-flight session response', async () => {
    let finish!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    useAuthStore.getState().setAuth(user, '', []);
    const boot = restoreSession();
    useAuthStore.getState().logout();
    finish(response({ user: wireUser, permissions: [] }));
    expect(await boot).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('persists identity without persisting credentials or trusting permissions on the next boot', async () => {
    useAuthStore.getState().setAuth({ ...user, role: 'admin' }, 'test-memory-token', ['settings']);
    const saved = JSON.parse(localStorage.getItem('lumex_auth')!);
    expect(saved.state.token).toBeNull();
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().user?.id).toBe(user.id);
    expect(useAuthStore.getState().permissions).toBeNull();
    expect(useAuthStore.getState().sessionStatus).toBe('pending');
  });

  it('seeds verified login permissions and settles logout without re-fetching authentication', async () => {
    installFetch();
    vi.spyOn(api, 'login').mockResolvedValue({ user, token: '', permissions: [] });
    vi.spyOn(api.commerceApi, 'mergeGuestCart').mockResolvedValue({} as Awaited<ReturnType<typeof api.commerceApi.mergeGuestCart>>);
    vi.spyOn(useWishlistStore.getState(), 'mergeOnLogin').mockResolvedValue();
    const restore = vi.spyOn(api, 'restoreSession');
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const login = renderHook(() => useLogin(), { wrapper });
    await act(async () => { await login.result.current.mutateAsync({ email: user.email, password: 'test-password' }); });
    expect(useAuthStore.getState().sessionStatus).toBe('authenticated');
    expect(client.getQueryData(queryKeys.me())).toEqual({ user, permissions: [] });
    client.setQueryData(['protected-test'], { private: true });
    const logout = renderHook(() => useLogout(), { wrapper });
    await act(async () => { await logout.result.current.mutateAsync(); });
    expect(useAuthStore.getState().sessionStatus).toBe('anonymous');
    expect(client.getQueryData(queryKeys.me())).toBeNull();
    expect(client.getQueryData(['protected-test'])).toBeUndefined();
    expect(restore).not.toHaveBeenCalled();
    login.unmount(); logout.unmount(); client.clear();
  });

  it('uses distinct public/admin caches and waits for verified server permissions', async () => {
    const publicRead = vi.spyOn(api, 'getPublicSettings').mockResolvedValue(settings as Awaited<ReturnType<typeof api.getPublicSettings>>);
    const adminRead = vi.spyOn(api, 'adminGetSettings').mockResolvedValue({ ...settings, finance: { private: true } } as unknown as Awaited<ReturnType<typeof api.adminGetSettings>>);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const publicHook = renderHook(() => useStoreSettings(), { wrapper });
    const adminHook = renderHook(() => useAdminStoreSettings(), { wrapper });
    await waitFor(() => expect(publicHook.result.current.isSuccess).toBe(true));
    expect(adminRead).not.toHaveBeenCalled();
    act(() => { useAuthStore.setState({ user: { ...user, role: 'admin' }, role: 'admin', permissions: ['settings'], sessionStatus: 'pending' }); });
    expect(adminRead).not.toHaveBeenCalled();
    act(() => { useAuthStore.getState().setAuth({ ...user, role: 'admin' }, '', ['settings']); });
    await waitFor(() => expect(adminHook.result.current.isSuccess).toBe(true));
    expect(publicRead).toHaveBeenCalledTimes(1);
    expect(adminRead).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(queryKeys.storeSettings)).toEqual(settings);
    expect(client.getQueryData(queryKeys.adminStoreSettings)).toHaveProperty('finance');
    publicHook.unmount(); adminHook.unmount(); client.clear();
  });
});

describe('bounded HTTP retry policy', () => {
  it.each([400, 401, 403, 404, 422])('does not retry HTTP %s', (status) => {
    expect(shouldRetryQuery(0, new ApiError(status, 'FAILED', 'Failed'))).toBe(false);
  });
  it('retries transient failures at most once and refuses unbounded Retry-After delays', () => {
    expect(shouldRetryQuery(0, new ApiError(500, 'FAILED', 'Failed'))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError(500, 'FAILED', 'Failed'))).toBe(false);
    const rateLimit = new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 5000);
    expect(shouldRetryQuery(0, rateLimit)).toBe(true);
    expect(shouldRetryQuery(1, rateLimit)).toBe(false);
    expect(queryRetryDelay(0, rateLimit)).toBe(5000);
    expect(shouldRetryQuery(0, new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 120_000))).toBe(false);
  });
  it('parses both Retry-After forms and rejects invalid values', () => {
    expect(parseRetryAfter('5')).toBe(5000);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', Date.parse('2026-01-01T00:00:00Z'))).toBe(5000);
    expect(parseRetryAfter('garbage')).toBeUndefined();
    expect(parseRetryAfter('-1')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
  it('retains 429 Retry-After and prevents remounts from bypassing the cooldown', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response({}, 429, { 'Retry-After': '5' }));
    await expect(request('/startup-rate-test')).rejects.toMatchObject({ status: 429, retryAfterMs: 5000 });
    await expect(request('/startup-rate-test')).rejects.toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    fetch.mockResolvedValue(response({ ok: true }));
    await expect(request('/startup-rate-test')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('bounds a response body that stalls after headers arrive', async () => {
    vi.useFakeTimers();
    const stalled = response({});
    vi.spyOn(stalled, 'text').mockImplementation(() => new Promise(() => {}));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(stalled);
    const assertion = expect(request('/startup-body-timeout', { timeoutMs: 20 }))
      .rejects.toMatchObject({ status: 0, code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(21);
    await assertion;
  });

  it('makes at most two network attempts for repeated 429 responses, respecting Retry-After', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({}, 429, { 'Retry-After': '2' }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: queryRetryDelay } } });
    const assertion = expect(client.fetchQuery({ queryKey: ['retry-bound'], queryFn: () => request('/startup-retry-bound') }))
      .rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it('keeps Sanctum credentials and the CSRF synchronizer on mutations', async () => {
    document.cookie = 'lumex_csrf=startup-csrf; path=/';
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response({ ok: true }));
    await request('/startup-csrf-test', { method: 'POST', body: { ok: true } });
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'include', headers: { 'x-csrf-token': 'startup-csrf' } });
    document.cookie = 'lumex_csrf=; max-age=0; path=/';
  });
});
