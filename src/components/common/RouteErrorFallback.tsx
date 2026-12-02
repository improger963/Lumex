import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { usePageSeo } from '../../lib/seo';
import { Logo } from '../layout/Logo';
import { Button } from '../ui/button';

export function RouteErrorFallback() {
  const { t } = useTranslation();
  const error = useRouteError();

  usePageSeo({
    title: `${t('errorBoundary.title')} — LUMEX`,
    description: t('errorBoundary.description'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (import.meta.env.DEV && error) {
      console.error('[LUMEX RouteError]', error);
    }
  }, [error]);

  const statusText = isRouteErrorResponse(error) ? String(error.status) : null;

  return (
    <div
      role="alert"
      className="flex min-h-[70vh] flex-col items-center justify-center bg-alabaster-50 px-4 py-12 text-center text-ink"
    >
      <div className="w-full max-w-md space-y-6 rounded-lg border border-alabaster-200 bg-alabaster-50 p-8 shadow-2">
        <div className="flex justify-center">
          <Logo size="md" />
        </div>

        <div className="mx-auto flex size-14 items-center justify-center rounded-md bg-status-danger/10 text-status-danger">
          <AlertTriangle className="size-7" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          {statusText && (
            <p className="font-mono text-caption font-semibold text-ink-muted tabular-nums">
              {statusText}
            </p>
          )}
          <h1 className="font-serif text-h3 font-medium text-ink">
            {t('errorBoundary.title')}
          </h1>
          <p className="text-small text-ink-muted">
            {t('errorBoundary.description')}
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.reload();
              }
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>{t('errorBoundary.retry')}</span>
          </Button>
          <Button
            variant="secondary"
            nativeButton={false}
            render={<a href="/" />}
          >
            <Home className="size-4" aria-hidden="true" />
            <span>{t('errorBoundary.home')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
