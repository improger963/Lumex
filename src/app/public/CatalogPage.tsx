import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { usePageSeo } from '../../lib/seo';

export function CatalogPage() {
  const { t } = useTranslation();
  const location = useLocation();

  const canonical =
    typeof window !== 'undefined'
      ? `${window.location.origin}${location.pathname}${location.search}`
      : undefined;

  usePageSeo({
    title: t('catalog.seoTitle'),
    description: t('catalog.seoDescription'),
    canonical,
  });

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('catalog.title') },
          ]}
        />
        <h1 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h1">
          {t('catalog.title')}
        </h1>
      </div>

      <CatalogBrowser />
    </div>
  );
}
