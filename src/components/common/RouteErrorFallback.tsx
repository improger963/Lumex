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
      className="flex min-h-[70vh] flex-col items-center justify-center bg-lumex-white px-4 py-12 text-center text-lumex-graphite"
    >
      <div className="w-full max-w-md space-y-6 rounded-xl border border-lumex-mist bg-white p-8 shadow-card">
        <div className="flex justify-center">
          <Logo size="md" />
        </div>

        <div className="mx-auto flex size-14 items-center justify-center rounded-pill bg-lumex-error/10 text-lumex-error">
          <AlertTriangle className="size-7" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          {statusText && (
            <p className="font-mono text-caption font-semibold text-lumex-stone tabular-nums">
              {statusText}
            </p>
          )}
          <h1 className="font-heading text-2xl font-bold text-lumex-graphite">
            {t('errorBoundary.title')}
          </h1>
          <p className="text-small text-lumex-stone">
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
            variant="outline"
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
