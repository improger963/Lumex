import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { ErrorState } from './components/common/ErrorState';
import { PageLoader } from './components/common/PageLoader';
import { Toaster } from './components/ui/sonner';
import { TooltipProvider } from './components/ui/tooltip';
import i18n from './lib/i18n';
import { ensureSeeded } from './services/seed';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function SeedGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [seedError, setSeedError] = useState(false);

  const runSeed = () => {
    setSeedError(false);
    void ensureSeeded()
      .then(() => {
        setReady(true);
      })
      .catch(() => {
        setSeedError(true);
      });
  };

  useEffect(() => {
    document.documentElement.lang = i18n.language || 'hy';
    runSeed();
  }, []);

  if (seedError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-lumex-white p-6">
        <ErrorState onRetry={runSeed} />
      </div>
    );
  }

  if (!ready) {
    return (
      <PageLoader
        fullScreen
        title={t('common.seedingTitle')}
        subtitle={t('common.seedingSubtitle')}
      />
    );
  }

  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <TooltipProvider>
          <SeedGate>{children}</SeedGate>
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>
  );
}
