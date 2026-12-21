import { useEffect, useState, type ReactNode } from 'react';
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { MotionConfig } from 'motion/react';
import { WifiOff, X, AlertTriangle } from 'lucide-react';
import { Button } from './components/ui/button';
import { useSiteContent } from './hooks/useContent';
import { useStoreSettings } from './hooks/useStoreSettings';
import { Toaster } from './components/ui/sonner';
import { TooltipProvider } from './components/ui/tooltip';
import i18n from './lib/i18n';
import { useLumexReducedMotion } from './lib/motion';
import { markStage } from './lib/perfStages';
import { getOrCreateVisitorId } from './lib/notifications';
import {
  notifySessionExpired,
  queryKeys,
  subscribeCrossTabDomainSync,
} from './lib/queryKeys';
import { cn } from './lib/utils';
import { api } from './services/apiClient';
import {
  apiErrorReference,
  getLastRequestId,
  isServerError,
  isTransportFailure,
  queryRetryDelay,
  shouldRetryQuery,
} from './services/http/client';
import { getRealtimeClient } from './services/realtime';
import { ApiError } from './services/types';
import { useAuthStore } from './store/authStore';

/**
 * Global API health, split into the two things it can actually be (BUG-016):
 *
 * - `offline` — the transport never produced an HTTP answer (`ApiError` status 0:
 *   no connection, DNS, CORS or a timeout). Two distinct requests failing that way,
 *   or the browser already reporting `navigator.onLine === false`, raise the banner.
 * - `server` — the backend answered with 5xx. The connection works; the request
 *   failed. Reporting that as a connection problem hides a real defect from the
 *   operator, so it gets its own banner carrying the error code and the
 *   `x-request-id` that matches the server log entry.
 *
 * Which of the two applies is derived from the caches on every transition, never
 * from a counter that any unrelated success can reset (see `collectFaults`).
 */
type ApiIssue = { kind: 'offline' } | { kind: 'server'; error: ApiError };
const failureListeners = new Set<(issue: ApiIssue | null) => void>();

function notifyFailureListeners(issue: ApiIssue | null) {
  for (const listener of failureListeners) {
    listener(issue);
  }
}

function isExpectedClientError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

function asApiError(error: unknown): ApiError | null {
  return error instanceof ApiError ? error : null;
}

/**
 * Outstanding faults, read straight from the caches (BUG-016).
 *
 * The caches already own the truth about which request last failed and how, so
 * mirroring it in module counters only adds a second state that can drift — and
 * the drift was the reported symptom: while the product directory answered 500 on
 * every page, size, sort and filter variant, brand/settings/wishlist calls kept
 * returning 200, and a single "has anything failed, reset on any success" counter
 * let each healthy response wipe the report of the still-broken endpoint. The
 * operator saw an empty table and no server fault at all.
 *
 * Deriving the issue means a fault clears exactly when its own request recovers,
 * never because an unrelated one succeeded.
 */
function collectFaults(): ApiError[] {
  const out: ApiError[] = [];
  for (const entry of [
    ...queryClient.getQueryCache().getAll(),
    ...queryClient.getMutationCache().getAll(),
  ]) {
    const error = asApiError(entry.state.error);
    // A 4xx is bad input, not an unhealthy API — it never belongs on the banner.
    if (error === null || isExpectedClientError(error)) continue;
    out.push(error);
  }

  return out;
}

/**
 * The one issue to report. A server fault wins over an offline claim: an HTTP 500
 * proves the connection works, so calling it "no internet" would be both false and
 * a cover-up of the failure the operator needs to report.
 */
function computeApiIssue(): ApiIssue | null {
  const errors = collectFaults();
  const server = errors.filter(isServerError).pop();
  if (server) return { kind: 'server', error: server };
  // One lone transport error is not enough to call the backend down; a single
  // aborted or timed-out request happens on healthy installs too. Two distinct
  // failing requests, or the browser itself reporting no link, is the signal.
  const browserOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (errors.filter(isTransportFailure).length >= 2 || browserOffline) {
    return { kind: 'offline' };
  }
  return null;
}

function refreshApiIssue() {
  notifyFailureListeners(computeApiIssue());
}

function handleUnauthorizedError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    const auth = useAuthStore.getState();
    // Backend mode holds the identity without a JS-readable token, so the
    // presence of a user is the signal that a session existed.
    if (auth.user || auth.token) {
      auth.logout();
      notifySessionExpired();
    }
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // The caches hold the fault state, so every transition only triggers a
    // recompute — there is nothing to keep in sync by hand.
    onError: (error) => {
      handleUnauthorizedError(error);
      refreshApiIssue();
    },
    onSuccess: refreshApiIssue,
  }),
  mutationCache: new MutationCache({
    onError: refreshApiIssue,
    onSuccess: refreshApiIssue,
  }),
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: shouldRetryQuery,
      retryDelay: queryRetryDelay,
      refetchOnMount: (query) => query.state.status !== 'error',
      // A reconnect proves the network changed, not the server. Refetching on it
      // is only meaningful for a request that failed for lack of a connection;
      // a 5xx would re-issue the same deterministic failure on every blip.
      refetchOnReconnect: (query) =>
        !isExpectedClientError(query.state.error) && !isServerError(query.state.error),
      // The RealtimeBridge visibility handler below already refreshes stale
      // active queries (throttled) when a tab regains visibility, and server
      // events drive targeted invalidation. A focus-triggered refetch on top
      // of that doubles the request burst on every alt-tab, so it stays off.
      refetchOnWindowFocus: false,
    },
    mutations: { retry: false },
  },
});

function ApiIssueBanner() {
  const { t } = useTranslation();
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [issue, setIssue] = useState<ApiIssue | null>(computeApiIssue);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      // A restored link disproves nothing on its own: the queries that failed for
      // lack of a connection are refetched by `refetchOnReconnect` above, and each
      // one clearing its own error is what retires the offline claim. A 5xx is
      // never cleared here — reconnecting does not fix a server fault (BUG-016).
      refreshApiIssue();
    };
    const handleOffline = () => {
      setIsOffline(true);
      setDismissed(false);
    };
    const listener = (next: ApiIssue | null) => {
      setIssue(next);
      if (next) setDismissed(false);
    };

    failureListeners.add(listener);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      failureListeners.delete(listener);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // The browser's own connectivity wins: with no link every failing request is a
  // symptom of that, so it is reported once as offline. When the link is up and
  // the backend still answered 5xx, the banner must say so instead.
  const offline = isOffline || issue?.kind === 'offline';
  const server = !isOffline && issue?.kind === 'server';
  if (dismissed || (!offline && !server)) {
    return null;
  }

  // The id is what makes the fault findable in the server log; the most recent
  // one this client saw is still the right window when the error itself had none.
  const reference = server && issue?.kind === 'server'
    ? apiErrorReference(issue.error, getLastRequestId())
    : null;

  return (
    <div
      role={server ? 'alert' : 'status'}
      aria-live={server ? 'assertive' : 'polite'}
      className="no-print sticky top-0 z-(--lumex-z-dropdown) border-b border-status-warning/35 bg-status-warning/15 px-4 py-2 text-ink"
    >
      <div className="lumex-container flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-small font-medium">
          {server ? (
            <AlertTriangle className="size-4 shrink-0 text-ink" aria-hidden="true" />
          ) : (
            <WifiOff className="size-4 shrink-0 text-ink" aria-hidden="true" />
          )}
          <span>{server ? t('errorBoundary.title') : t('offline.banner')}</span>
          {reference && (
            <span className="truncate font-mono text-caption text-ink-muted">{reference}</span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => setDismissed(true)}
          aria-label={t('offline.dismiss')}
          className="shrink-0 text-ink hover:bg-surface-muted"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function AuthHydrator() {
  const prefersReduced = useLumexReducedMotion();
  const sessionQuery = useQuery({
    queryKey: queryKeys.me(),
    queryFn: () => api.restoreSession(),
    staleTime: Infinity,
    retry: false,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Even an offline boot must settle via the transport's bounded timeout.
    networkMode: 'always',
  });

  useEffect(() => {
    const current = useAuthStore.getState();
    if (sessionQuery.isSuccess) {
      const session = sessionQuery.data;
      if (session) current.setAuth(session.user, current.token, session.permissions);
      else current.logout();
    } else if (sessionQuery.isError && current.sessionStatus === 'pending') {
      current.logout();
    }
  }, [sessionQuery.data, sessionQuery.status, sessionQuery.dataUpdatedAt]);

  if (!sessionQuery.isPending) return null;

  return (
    <div
      role="progressbar"
      aria-label="Session verification"
      className="pointer-events-none fixed inset-x-0 top-0 z-(--lumex-z-dropdown) h-0.5 overflow-hidden bg-lime-600/20"
    >
      <div
        className={cn(
          'h-full w-1/2 bg-lime-600',
          !prefersReduced && 'animate-pulse motion-reduce:animate-none',
        )}
      />
    </div>
  );
}

function RealtimeBridge() {
  useEffect(() => {
    const client = getRealtimeClient();
    client.attachQueryClient(queryClient);
    client.setSessionResolver(() => {
      const state = useAuthStore.getState();
      const verified = state.sessionStatus === 'authenticated' && state.permissions !== null;
      return {
        userId: verified ? state.user?.id ?? null : null,
        role: verified ? state.role ?? 'visitor' : 'visitor',
        visitorId: getOrCreateVisitorId(),
        // Audit F09: the confidential staff channels are capability-gated, so
        // the client mirror needs the session's own permission list. Only a
        // verified session exposes it; the server authorizer stays the authority.
        permissions: verified ? state.permissions : null,
      };
    });
    void client.start();

    const unsubDomain = subscribeCrossTabDomainSync(queryClient);

    let lastVisibilityRefresh = 0;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibilityRefresh < 2000) return;
      lastVisibilityRefresh = now;
      void queryClient.invalidateQueries({ type: 'active', stale: true,
        predicate: (query) => query.queryKey[0] !== 'me' && query.state.status !== 'error',
      }, { cancelRefetch: false });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubDomain();
      client.stop();
    };
  }, []);

  // Audit performance sweep: depend on the monotonic sessionRevision rather
  // than the permissions array, whose identity changes on every auth store
  // write and would re-run sync even when the session itself did not change.
  // syncSubscriptions is idempotent, so fewer triggers means fewer no-op passes.
  const sessionRevision = useAuthStore((s) => s.sessionRevision);

  useEffect(() => {
    getRealtimeClient().syncSubscriptions();
  }, [sessionRevision]);

  return null;
}

function PublicBootstrap({ children }: { children: ReactNode }) {
  // Warm optional public data without gating or remounting the route tree.
  useSiteContent();
  useStoreSettings();

  useEffect(() => {
    document.documentElement.lang = i18n.language || 'hy';
  }, []);

  useEffect(() => {
    markStage('gate:open');
  }, []);

  return (
    <>
      <ApiIssueBanner />
      <AuthHydrator />
      <RealtimeBridge />
      {children}
    </>
  );
}

function ResponsiveToaster() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return (
    <Toaster
      position={isMobile ? 'top-center' : 'bottom-right'}
      duration={4000}
      visibleToasts={3}
    />
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <TooltipProvider>
            <PublicBootstrap>{children}</PublicBootstrap>
            <ResponsiveToaster />
          </TooltipProvider>
        </I18nextProvider>
      </QueryClientProvider>
    </MotionConfig>
  );
}
