import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Logo } from '../../components/layout/Logo';
import { Button } from '../../components/ui/button';
import { usePageSeo } from '../../lib/seo';

export function NotFoundPage() {
  const { t } = useTranslation();

  usePageSeo({
    title: `404 — ${t('pages.notFoundTitle')} — LUMEX`,
    description: t('pages.notFoundDesc'),
  });

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-20 text-center">
      <Logo size="md" className="mb-6" />
      <p className="font-heading text-display text-lumex-graphite tabular-nums">
        404
      </p>
      <h1 className="mt-2 font-heading text-h2 text-lumex-graphite">
        {t('pages.notFoundTitle')}
      </h1>
      <p className="mt-2 text-body text-lumex-stone">
        {t('pages.notFoundDesc')}
      </p>
      <Button className="mt-6" nativeButton={false} render={<Link to="/" />}>
        {t('common.backHome')}
      </Button>
    </div>
  );
}
