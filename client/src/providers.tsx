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
import { WifiOff, X } from 'lucide-react';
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
import { shouldRetryQuery, queryRetryDelay } from './services/http/client';
import { getRealtimeClient } from './services/realtime';
import { ApiError } from './services/types';
import { useAuthStore } from './store/authStore';

let networkFailureCount = 0;
const failureListeners = new Set<(hasIssue: boolean) => void>();

function notifyFailureListeners(hasIssue: boolean) {
  for (const listener of failureListeners) {
    listener(hasIssue);
  }
}

function isExpectedClientError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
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
    onError: (error) => {
      handleUnauthorizedError(error);
      if (isExpectedClientError(error)) return;
      networkFailureCount += 1;
      if (networkFailureCount >= 2 || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        notifyFailureListeners(true);
      }
    },
    onSuccess: () => {
      if (networkFailureCount > 0) {
        networkFailureCount = 0;
        notifyFailureListeners(false);
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      handleUnauthorizedError(error);
      if (isExpectedClientError(error)) return;
      networkFailureCount += 1;
      if (networkFailureCount >= 2 || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        notifyFailureListeners(true);
      }
    },
    onSuccess: () => {
      if (networkFailureCount > 0) {
        networkFailureCount = 0;
        notifyFailureListeners(false);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: shouldRetryQuery,
      retryDelay: queryRetryDelay,
      refetchOnMount: (query) => query.state.status !== 'error',
      refetchOnReconnect: (query) => !isExpectedClientError(query.state.error),
      // The RealtimeBridge visibility handler below already refreshes stale
      // active queries (throttled) when a tab regains visibility, and server
      // events drive targeted invalidation. A focus-triggered refetch on top
      // of that doubles the request burst on every alt-tab, so it stays off.
      refetchOnWindowFocus: false,
    },
    mutations: { retry: false },
  },
});

function OfflineBanner() {
  const { t } = useTranslation();
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [hasApiIssue, setHasApiIssue] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      networkFailureCount = 0;
      setHasApiIssue(false);
      setDismissed(false);
    };
    const handleOffline = () => {
      setIsOffline(true);
      setDismissed(false);
    };
    const listener = (hasIssue: boolean) => {
      setHasApiIssue(hasIssue);
      if (hasIssue) setDismissed(false);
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

  if (dismissed || (!isOffline && !hasApiIssue)) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print sticky top-0 z-(--lumex-z-dropdown) border-b border-status-warning/35 bg-status-warning/15 px-4 py-2 text-ink"
    >
      <div className="lumex-container flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-small font-medium">
          <WifiOff className="size-4 shrink-0 text-ink" aria-hidden="true" />
          <span>{t('offline.banner')}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => setDismissed(true)}
          aria-label={t('offline.dismiss')}
          className="text-ink hover:bg-surface-muted"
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
      <OfflineBanner />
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
