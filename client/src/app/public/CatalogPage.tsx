import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CmsBannerSlot } from '../../components/common/CmsBannerSlot';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { buildItemListJsonLd, resolveCanonicalUrl, usePageSeo } from '../../lib/seo';
import { buildCanonicalUrl, hasSeoFilterParams } from '../../lib/seoConfig';
import { getLocalized } from '../../lib/utils';
import type { Locale, PublicProduct } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function CatalogPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [total, setTotal] = useState<number | undefined>();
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

  const canonical = resolveCanonicalUrl('/catalog', lang);
  const hasFilters =
    seoMeta.activeFilterCount > 0 || hasSeoFilterParams(location.search);

  const jsonLd = useMemo(() => {
    if (seoMeta.page !== 1 || seoMeta.products.length === 0) return undefined;
    return buildItemListJsonLd(
      seoMeta.products.slice(0, 24).map((p, idx) => ({
        position: idx + 1,
        name: getLocalized(p.name, lang),
        url: buildCanonicalUrl(`/product/${p.slug}`, '', lang),
        image: p.images[0],
      })),
    );
  }, [seoMeta.page, seoMeta.products, lang]);

  usePageSeo({
    title: t('catalog.seoTitle'),
    description: t('catalog.seoDescription'),
    canonical,
    robots: hasFilters ? 'noindex,follow' : 'index,follow',
    jsonLd,
  });

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Breadcrumbs
          className="mb-3"
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('catalog.title') },
          ]}
        />
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-heading text-section font-bold text-ink">{t('catalog.title')}</h1>
          <p aria-live="polite" className="text-small text-ink-muted tabular-nums">
            {total !== undefined ? t('catalog.resultCount', { count: total }) : null}
          </p>
        </div>
      </div>

      <CmsBannerSlot placement="catalog" />
      <CatalogBrowser onSeoDataChange={handleSeoDataChange} onTotalChange={setTotal} />
    </div>
  );
}
