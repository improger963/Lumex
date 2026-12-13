import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { queryKeys } from '../../lib/queryKeys';
import { usePageSeo } from '../../lib/seo';
import { api } from '../../services/apiClient';
import {
  clearBackendSession,
  getApiBaseUrl,
  getApiTransport,
  getLastRequestId,
  readBackendSession,
  request,
  saveBackendSession,
  subscribeTransportLog,
  type BackendSession,
  type TransportLogEntry,
} from '../../services/http/client';
import { getRealtimeClient } from '../../services/realtime/RealtimeClient';
import {
  useRealtimeEvent,
  useRealtimeStatus,
  useTopic,
} from '../../services/realtime/hooks';
import type { CategoryChangedEvent } from '../../services/realtime/types';
import { ApiError, type Category, type CategoryPayload } from '../../services/types';

/**
 * Dev console for the first backend slice (categories).
 *
 * It exercises the whole contract from `server/docs/FRONTEND_INTEGRATION.md`:
 * bearer login → public read → guarded write → `category.changed` arriving over
 * the realtime channel. The rest of the storefront is untouched: with
 * `VITE_API_TRANSPORT=mock` (the default) every call below answers from
 * IndexedDB, so this page still works with the backend switched off.
 */

interface LoginPayload {
  token: string;
  expiresAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: 'admin' | 'manager' | 'customer';
    blocked: boolean;
  };
}

interface RealtimeLogEntry {
  id: string;
  type: string;
  entityIds: string[];
  at: number;
  version?: number;
}

interface Draft {
  slug: string;
  nameHy: string;
  nameRu: string;
  parentId: string;
}

const EMPTY_DRAFT: Draft = { slug: '', nameHy: '', nameRu: '', parentId: '' };

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.status} ${error.code} — ${error.message}`;
  }
  if (error instanceof Error) return error.message;
  return 'Unexpected error';
}

function statusTone(status: string): string {
  if (status === 'online') return 'bg-status-success';
  if (status === 'connecting' || status === 'reconnecting') return 'bg-status-warning';
  return 'bg-status-danger';
}

export function BackendSyncPage() {
  usePageSeo({
    title: 'Backend sync console',
    description: 'Developer console for the categories integration slice.',
    robots: 'noindex,nofollow',
  });

  const queryClient = useQueryClient();
  const transport = getApiTransport();
  const baseUrl = getApiBaseUrl();
  const realtime = useRealtimeStatus();
  useTopic('public');

  const [session, setSession] = useState<BackendSession | null>(() => readBackendSession());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  const [transportLog, setTransportLog] = useState<TransportLogEntry[]>([]);
  const [eventLog, setEventLog] = useState<RealtimeLogEntry[]>([]);

  useEffect(() => {
    return subscribeTransportLog((entry) => {
      setTransportLog((previous) => [entry, ...previous].slice(0, 12));
    });
  }, []);

  const onCategoryChanged = useCallback((event: CategoryChangedEvent) => {
    // Logging only: `RealtimeBridge` already maps `category.changed` onto
    // `categoryChanged` and invalidates `queryKeys.categories`. Invalidating here
    // as well would double the refetch of every event.
    setEventLog((previous) =>
      [
        {
          id: event.id,
          type: event.type,
          entityIds: event.entityIds ?? [],
          at: event.ts,
          version: event.version,
        },
        ...previous,
      ].slice(0, 10),
    );
  }, []);

  useRealtimeEvent('category.changed', onCategoryChanged);

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api.getCategories(),
    staleTime: 5_000,
  });

  const categories = categoriesQuery.data ?? [];

  // The newest categories call tells which path actually served the list: the
  // backend, or the mock fallback that took over because it was unreachable.
  const lastCategoriesCall = transportLog.find((entry) => entry.path.startsWith('/categories'));
  const servedBy =
    lastCategoriesCall?.source === 'mock-fallback' ? 'mock (fallback)' : transport;

  const roots = useMemo(
    () => categories.filter((category) => category.parentId === null),
    [categories],
  );

  const restartRealtime = () => {
    const client = getRealtimeClient();
    client.stop();
    void client.start();
  };

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const response = await request<LoginPayload>('/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
        anonymous: true,
      });
      const next: BackendSession = {
        token: response.token,
        expiresAt: response.expiresAt,
        user: {
          id: response.user.id,
          name: response.user.name,
          email: response.user.email,
          phone: response.user.phone,
          role: response.user.role,
          blocked: response.user.blocked,
        },
      };
      saveBackendSession(next);
      setSession(next);
      setPassword('');
      // The socket authenticates from the handshake, so reconnect to pick up
      // the new bearer token instead of waiting for the next network blip.
      restartRealtime();
    } catch (error) {
      setAuthError(describeError(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = () => {
    clearBackendSession();
    setSession(null);
    restartRealtime();
  };

  const createCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = draft.slug.trim();
    if (slug === '') {
      setMutationError('A slug is required.');
      return;
    }
    setMutating(true);
    setMutationError(null);
    try {
      const payload: CategoryPayload = {
        slug,
        name: {
          hy: draft.nameHy.trim() || slug,
          ru: draft.nameRu.trim() || slug,
        },
        parentId: draft.parentId === '' ? null : draft.parentId,
      };
      await api.adminCreateCategory(payload);
      setDraft(EMPTY_DRAFT);
      await queryClient.invalidateQueries({ queryKey: queryKeys.categories });
    } catch (error) {
      setMutationError(describeError(error));
    } finally {
      setMutating(false);
    }
  };

  const removeCategory = async (category: Category) => {
    setMutating(true);
    setMutationError(null);
    try {
      await api.adminDeleteCategory(category.id);
      await queryClient.invalidateQueries({ queryKey: queryKeys.categories });
    } catch (error) {
      setMutationError(describeError(error));
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="font-heading text-section font-bold text-ink">Backend sync console</h1>
        <p className="max-w-3xl text-small text-ink-muted">
          Integration slice: <span className="font-semibold text-ink">categories</span>. Everything
          else in the storefront keeps running on IndexedDB. With{' '}
          <code className="text-caption">VITE_API_TRANSPORT=mock</code> this page is a pure mock
          console; with <code className="text-caption">http</code> it speaks to the API and falls
          back to the mock whenever the server is unreachable.
        </p>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="API transport" value={transport} />
          <Fact label="API base" value={baseUrl} />
          <Fact
            label="Realtime"
            value={`${realtime.mode} · ${realtime.status}`}
            dot={statusTone(realtime.status)}
          />
          <Fact label="Last request id" value={getLastRequestId() ?? '—'} />
        </dl>
      </header>

      <section className="rounded-card border border-border bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-large font-semibold text-ink">Backend session</h2>
            <p className="text-small text-ink-muted">
              Bearer token from <code className="text-caption">POST /api/v1/auth/login</code>.
              Stored under its own key; the storefront&apos;s own auth store is untouched.
            </p>
          </div>
          {session ? (
            <Button variant="outline" size="sm" type="button" onClick={signOut}>
              Sign out
            </Button>
          ) : null}
        </div>

        {session ? (
          <dl className="mt-4 grid gap-2 text-small sm:grid-cols-3">
            <Fact label="User" value={session.user.name || session.user.email} />
            <Fact label="Role" value={session.user.role} />
            <Fact
              label="Expires"
              value={new Date(session.expiresAt).toLocaleString()}
            />
          </dl>
        ) : (
          <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={signIn}>
            <label className="space-y-1 text-caption text-ink-muted">
              <span>Email</span>
              <Input
                autoComplete="username"
                type="email"
                value={email}
                placeholder="admin@example.com"
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="space-y-1 text-caption text-ink-muted">
              <span>Password</span>
              <Input
                autoComplete="current-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <div className="flex items-end">
              <Button type="submit" loading={authBusy} disabled={!email || !password}>
                Sign in
              </Button>
            </div>
          </form>
        )}

        {authError ? (
          <p className="mt-3 rounded-control bg-status-danger-soft px-3 py-2 text-small text-status-danger">
            {authError}
          </p>
        ) : null}
      </section>

      <section className="rounded-card border border-border bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-heading text-large font-semibold text-ink">Categories</h2>
          <p aria-live="polite" className="text-caption text-ink-muted tabular-nums">
            {categoriesQuery.isFetching
              ? 'refreshing…'
              : `${categories.length} row(s) from ${servedBy}`}
          </p>
        </div>

        {categoriesQuery.isError ? (
          <p className="mt-3 rounded-control bg-status-danger-soft px-3 py-2 text-small text-status-danger">
            {describeError(categoriesQuery.error)}
          </p>
        ) : null}

        <ul className="mt-4 divide-y divide-border-subtle">
          {categories.map((category) => (
            <li key={category.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-body text-ink">
                {category.name.hy || category.slug}
              </span>
              <span className="text-caption text-ink-muted">{category.slug}</span>
              <span className="text-caption text-ink-muted tabular-nums">
                order {category.order ?? 0} · v{category.version ?? 1}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={mutating}
                onClick={() => void removeCategory(category)}
              >
                Delete
              </Button>
            </li>
          ))}
          {categories.length === 0 && !categoriesQuery.isLoading ? (
            <li className="py-3 text-small text-ink-muted">No categories yet.</li>
          ) : null}
        </ul>

        <form className="mt-5 grid gap-3 sm:grid-cols-4" onSubmit={createCategory}>
          <label className="space-y-1 text-caption text-ink-muted">
            <span>Slug</span>
            <Input
              value={draft.slug}
              placeholder="power-tools"
              onChange={(event) => setDraft({ ...draft, slug: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-caption text-ink-muted">
            <span>Name (hy)</span>
            <Input
              value={draft.nameHy}
              onChange={(event) => setDraft({ ...draft, nameHy: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-caption text-ink-muted">
            <span>Name (ru)</span>
            <Input
              value={draft.nameRu}
              onChange={(event) => setDraft({ ...draft, nameRu: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-caption text-ink-muted">
            <span>Parent</span>
            <select
              className="h-11 w-full rounded-control border border-border-default bg-surface px-3 text-base text-ink"
              value={draft.parentId}
              onChange={(event) => setDraft({ ...draft, parentId: event.target.value })}
            >
              <option value="">None (root)</option>
              {roots.map((root) => (
                <option key={root.id} value={root.id}>
                  {root.name.hy || root.slug}
                </option>
              ))}
            </select>
          </label>
          <div className="sm:col-span-4">
            <Button type="submit" loading={mutating} disabled={draft.slug.trim() === ''}>
              Create category
            </Button>
          </div>
        </form>

        {mutationError ? (
          <p className="mt-3 rounded-control bg-status-danger-soft px-3 py-2 text-small text-status-danger">
            {mutationError}
          </p>
        ) : null}
      </section>

      <section className="rounded-card border border-border bg-surface p-5 shadow-card">
        <h2 className="font-heading text-large font-semibold text-ink">Realtime feed</h2>
        <p className="text-small text-ink-muted">
          Topic <code className="text-caption">public</code>. A write through the API publishes
          <code className="ml-1 text-caption">category.changed</code>, which invalidates the query
          above — no reload.
        </p>
        <ul className="mt-3 space-y-1">
          {eventLog.map((entry) => (
            <li key={entry.id} className="flex flex-wrap gap-2 text-caption text-ink-muted">
              <span className="tabular-nums">{new Date(entry.at).toLocaleTimeString()}</span>
              <span className="font-semibold text-ink">{entry.type}</span>
              <span>{entry.entityIds.join(', ') || '—'}</span>
              {entry.version !== undefined ? <span>v{entry.version}</span> : null}
            </li>
          ))}
          {eventLog.length === 0 ? (
            <li className="text-small text-ink-muted">No events yet.</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-card border border-border bg-surface p-5 shadow-card">
        <h2 className="font-heading text-large font-semibold text-ink">Transport log</h2>
        <p className="text-small text-ink-muted">
          Every request the slice made, with the <code className="text-caption">x-request-id</code>{' '}
          echoed by the CORS-exposed header.
        </p>
        <ul className="mt-3 divide-y divide-border-subtle">
          {transportLog.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-3 py-1.5 text-caption text-ink-muted"
            >
              <span className="font-semibold text-ink">{entry.method}</span>
              <span className="min-w-0 flex-1 truncate">{entry.path}</span>
              <span className="tabular-nums">{entry.status ?? entry.code ?? '—'}</span>
              <span className="tabular-nums">{entry.durationMs} ms</span>
              <span className="font-mono text-micro">{entry.requestId ?? 'no request id'}</span>
              <span
                className={
                  entry.source === 'http'
                    ? 'text-status-success'
                    : 'text-status-warning'
                }
              >
                {entry.source}
              </span>
            </li>
          ))}
          {transportLog.length === 0 ? (
            <li className="py-2 text-small text-ink-muted">
              No requests recorded in this session yet.
            </li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}

function Fact({
  label,
  value,
  dot,
}: {
  label: string;
  value: string;
  dot?: string;
}) {
  return (
    <div className="rounded-control bg-surface-muted px-3 py-2">
      <dt className="text-micro uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="flex items-center gap-2 text-small text-ink">
        {dot ? <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" /> : null}
        <span className="min-w-0 truncate">{value}</span>
      </dd>
    </div>
  );
}
