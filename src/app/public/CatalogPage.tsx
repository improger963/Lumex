import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { LineAccent } from '../../components/common/LineAccent';
import { buildItemListJsonLd, usePageSeo } from '../../lib/seo';
import { getLocalized } from '../../lib/utils';
import type { Locale, PublicProduct } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function CatalogPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [seoMeta, setSeoMeta] = useState<{
    products: PublicProduct[];
    page: number;
    activeFilterCount: number;
  }>({ products: [], page: 1, activeFilterCount: 0 });

  const handleSeoDataChange = useCallback(
    (meta: { products: PublicProduct[]; page: number; activeFilterCount: number }) => {
      setSeoMeta(meta);
    },
    [],
  );

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/catalog`;
  const hasFilters = seoMeta.activeFilterCount > 0 || Boolean(location.search);

  const jsonLd = useMemo(() => {
    if (seoMeta.page !== 1 || seoMeta.products.length === 0) return undefined;
    return buildItemListJsonLd(
      seoMeta.products.slice(0, 24).map((p, idx) => ({
        position: idx + 1,
        name: getLocalized(p.name, lang),
        url: `${origin}/product/${p.slug}`,
        image: p.images[0],
      })),
    );
  }, [seoMeta.page, seoMeta.products, lang, origin]);

  usePageSeo({
    title: t('catalog.seoTitle'),
    description: t('catalog.seoDescription'),
    canonical,
    robots: hasFilters ? 'noindex,follow' : 'index,follow',
    jsonLd,
  });

  return (
    <div className="space-y-8">
      <div className="space-y-3 border-b border-lumex-mist pb-6">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('catalog.title') },
          ]}
        />
        <div className="flex items-center gap-3">
          <LineAccent />
          <span className="text-eyebrow uppercase text-lumex-mint-deep">
            LUMEX
          </span>
        </div>
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
          {t('catalog.title')}
        </h1>
      </div>

      <CatalogBrowser onSeoDataChange={handleSeoDataChange} />
    </div>
  );
}
