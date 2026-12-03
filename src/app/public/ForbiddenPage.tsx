import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { usePageSeo } from '../../lib/seo';

export function ForbiddenPage() {
  const { t } = useTranslation();

  usePageSeo({
    title: `403 — ${t('forbidden.title')} | LUMEX`,
    description: t('forbidden.description'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-4 py-16 text-center">
      <div className="w-full space-y-6 rounded-lg border border-alabaster-200 bg-alabaster-50 p-8 shadow-2">
        <div className="mx-auto flex size-14 items-center justify-center rounded-md border border-status-danger/25 bg-status-danger/10 text-status-danger">
          <ShieldAlert className="size-7" strokeWidth={1.5} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="font-mono text-caption font-semibold uppercase tracking-[0.14em] text-status-danger">
            403
          </p>
          <h1 className="font-serif text-h2 font-medium text-ink">
            {t('forbidden.title')}
          </h1>
          <p className="text-small text-ink-muted">{t('forbidden.description')}</p>
        </div>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Button variant="secondary" nativeButton={false} render={<Link to="/admin" />}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>{t('forbidden.backAdmin')}</span>
          </Button>
          <Button nativeButton={false} render={<Link to="/" />}>
            <span>{t('common.backHome')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
