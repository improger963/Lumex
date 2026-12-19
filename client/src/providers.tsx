import { useEffect, useState, type ReactNode } from 'react';
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { MotionConfig } from 'motion/react';
import { WifiOff, X } from 'lucide-react';
import { ErrorState } from './components/common/ErrorState';
import { PageLoader } from './components/common/PageLoader';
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
  onDomainSync,
  subscribeCrossTabDomainSync,
} from './lib/queryKeys';
import { cn } from './lib/utils';
import { api } from './services/apiClient';
import { isBackendAuthMode } from './services/http/client';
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
      retry: 1,
      // The RealtimeBridge visibility handler below already refreshes stale
      // active queries (throttled) when a tab regains visibility, and server
      // events drive targeted invalidation. A focus-triggered refetch on top
      // of that doubles the request burst on every alt-tab, so it stays off.
      refetchOnWindowFocus: false,
    },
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
  const [hydrating, setHydrating] = useState(false);
  const prefersReduced = useLumexReducedMotion();

  useEffect(() => {
    let active = true;
    const state = useAuthStore.getState();
    // Backend mode verifies the HttpOnly cookie even though no token is visible;
    // demo mode only has something to restore when a local token exists.
    const shouldRestore = isBackendAuthMode() || Boolean(state.token);
    if (shouldRestore) setHydrating(true);
    else return;

    void api
      .restoreSession()
      .then((session) => {
        if (!active) return;
        const current = useAuthStore.getState();
        if (session) {
          current.setAuth(session.user, current.token, session.permissions);
        } else {
          current.logout();
        }
      })
      .catch(() => {
        if (!active) return;
        useAuthStore.getState().logout();
      })
      .finally(() => {
        if (active) setHydrating(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (!hydrating) return null;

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
  const userId = useAuthStore((s) => s.user?.id);
  const role = useAuthStore((s) => s.role);

  useEffect(() => {
    const client = getRealtimeClient();
    client.attachQueryClient(queryClient);
    client.setSessionResolver(() => {
      const state = useAuthStore.getState();
      return {
        userId: state.user?.id ?? null,
        role: state.role ?? 'visitor',
        visitorId: getOrCreateVisitorId(),
      };
    });
    void client.start();

    const unsubDomain = subscribeCrossTabDomainSync(queryClient);
    const syncSessionFromRemote = () => {
      const { token, user } = useAuthStore.getState();
      if (!token && !user) return;
      void api
        .restoreSession()
        .then((session) => {
          const latest = useAuthStore.getState();
          if (!latest.token && !latest.user) return;
          if (session) {
            latest.setAuth(session.user, latest.token, session.permissions);
          } else {
            latest.logout();
            notifySessionExpired();
            queryClient.clear();
          }
        })
        .catch(() => {
          const latest = useAuthStore.getState();
          if (latest.token || latest.user) {
            latest.logout();
            notifySessionExpired();
            queryClient.clear();
          }
        });
    };
    const unsubUserSync = onDomainSync('userChanged', syncSessionFromRemote);
    const unsubBackupSync = onDomainSync('backupRestored', syncSessionFromRemote);

    let lastVisibilityRefresh = 0;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibilityRefresh < 2000) return;
      lastVisibilityRefresh = now;
      void queryClient.invalidateQueries({ type: 'active', stale: true });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubUserSync();
      unsubBackupSync();
      unsubDomain();
      client.stop();
    };
  }, []);

  useEffect(() => {
    getRealtimeClient().syncSubscriptions();
  }, [userId, role]);

  return null;
}

function SeedGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [seedError, setSeedError] = useState(false);
  const [databaseBlocked, setDatabaseBlocked] = useState(false);
  // CMS copy (announcement strip, hero headline, footer details) arrives ~300 ms
  // after the first paint. Painting the shell before it lands made the whole page
  // jump (CLS 0.13 on / at 768). Both reads share the cache the pages use.
  const contentQuery = useSiteContent();
  const settingsQuery = useStoreSettings();
  const contentReady = !contentQuery.isLoading && !settingsQuery.isLoading;

  const runSeed = () => {
    setSeedError(false);
    void import('./services/seed')
      .then(({ ensureSeeded }) => ensureSeeded())
      .then(() => {
        setDatabaseBlocked(false);
        setReady(true);
      })
      .catch(() => {
        setSeedError(true);
      });
  };

  useEffect(() => {
    document.documentElement.lang = i18n.language || 'hy';
    const blocked = () => setDatabaseBlocked(true);
    window.addEventListener('lumex:database-blocked', blocked);
    runSeed();
    return () => window.removeEventListener('lumex:database-blocked', blocked);
  }, []);

  useEffect(() => {
    if (ready && contentReady) markStage('gate:open');
  }, [ready, contentReady]);

  if (seedError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg-page p-6">
        <ErrorState onRetry={runSeed} />
      </div>
    );
  }

  if (!ready || !contentReady) {
    return (
      <PageLoader
        fullScreen
        title={t('common.seedingTitle')}
        subtitle={t(databaseBlocked ? 'retail.databaseBlocked' : 'common.seedingSubtitle')}
      />
    );
  }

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
            <SeedGate>{children}</SeedGate>
            <ResponsiveToaster />
          </TooltipProvider>
        </I18nextProvider>
      </QueryClientProvider>
    </MotionConfig>
  );
}
