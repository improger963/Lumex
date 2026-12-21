import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, MapPin } from 'lucide-react';
import { LegalPageLayout } from '../../../components/legal/LegalPageLayout';
import { RichText } from '../../../components/common/RichText';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/button';
import {
  useCmsPageOverride,
  useContentTranslator,
  useMediaMap,
  useSiteBrand,
} from '../../../hooks/useContent';
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import { REGIONS } from '../../../lib/constants';
import { resolveShippingMethodConfig } from '../../../lib/delivery';
import { legalHy, legalRu } from '../../../lib/legalContent';
import { extractRichTextHeadings } from '../../../lib/richText';
import { buildBreadcrumbJsonLd, resolveCanonicalUrl, usePageSeo } from '../../../lib/seo';
import { buildCanonicalUrl } from '../../../lib/seoConfig';
import { getLocalized } from '../../../lib/utils';
import type { Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

export function DeliveryPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const { brandName, formatTitle } = useSiteBrand();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();

  const canonical = resolveCanonicalUrl('/legal/delivery', lang);
  const homeUrl = buildCanonicalUrl('/', '', lang);
  const content = lang === 'ru' ? legalRu.delivery : legalHy.delivery;
  const cmsRecord = useCmsPageOverride('delivery');
  // A published record with no body is an empty authoring slot, not an
  // override: the bundled copy must keep rendering until the CMS page is
  // actually written.
  const cms = cmsRecord?.hasBody ? cmsRecord : null;
  const title = cmsRecord?.title || content.title;
  const cmsToc = cms ? extractRichTextHeadings(cms.nodes) : undefined;
  const regions = settings ? settings.regions.filter((zone) => zone.enabled !== false) : REGIONS;
  const pickupEnabled = settings?.shippingMethods?.find((method) => method.id === 'pickup')?.enabled ?? true;
  const address = settings
    ? getLocalized(settings.address, lang)
    : t('footer.address');
  const hours = settings
    ? getLocalized(settings.workingHours, lang)
    : t('footer.hours');

  const yerevanCfg = resolveShippingMethodConfig('yerevan_courier', settings);
  const regionsCfg = resolveShippingMethodConfig('regions_courier', settings);
  const getRegionTransitLabel = (regionId: string) => {
    const zone = regions.find((row) => row.id === regionId);
    if (zone?.description) return getLocalized(zone.description, lang);
    const range = zone?.transitDays ?? (regionId === 'yerevan'
        ? yerevanCfg.transitDays
        : regionsCfg.regionTransitDays?.[regionId] ?? regionsCfg.transitDays);
    if (settings?.shippingMethods && range) {
      const label =
        range.min === range.max
          ? `${range.min}`
          : `${range.min}–${range.max}`;
      return lang === 'ru' ? `${label} раб. дн.` : `${label} աշխ. օր`;
    }
    return regionId === 'yerevan'
      ? t('legal.delivery.yerevanTime')
      : t('legal.delivery.marzTime');
  };

  usePageSeo({
    title: cmsRecord
      ? tr(cmsRecord.page.seo?.title, '') || formatTitle(cmsRecord.title)
      : formatTitle(content.title),
    description: tr(cmsRecord?.page.seo?.description, content.seoDescription),
    canonical,
    siteName: brandName,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: homeUrl },
      { name: title, url: canonical ?? homeUrl },
    ]),
  });

  return (
    <LegalPageLayout
      title={title}
      sections={cms ? [] : content.sections.filter((section) =>
        (!settings || !['zones', 'rates'].includes(section.id)) &&
        (pickupEnabled || section.id !== 'pickup'))}
      tocSections={cms ? cmsToc : undefined}
      extraContent={
        <div className="space-y-6">
          {cms ? (
            <RichText
              nodes={cms.nodes}
              lang={cms.lang}
              resolveMedia={(id) => mediaMap[id] ?? null}
              className="space-y-3"
            />
          ) : null}
          <section className="space-y-3">
            <h2 className="font-heading text-h3 font-bold text-ink">
              {t('legal.delivery.zonesTitle')}
            </h2>
            <div className="overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1">
              {/* Mobile stacked zone cards */}
              <div className="divide-y divide-border-subtle sm:hidden">
                {regions.map((region) => (
                  <div key={region.id} className="space-y-2 p-4 text-small">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {getLocalized(region.name, lang)}
                      </span>
                      <span className="font-bold text-ink tabular-nums whitespace-nowrap">
                        <Money amount={region.shippingCost} />
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
                      <span>{getRegionTransitLabel(region.id)}</span>
                      <span className="tabular-nums">
                        {t('legal.delivery.freeAboveCol')}:{' '}
                        {region.freeAbove ? (
                          <Money amount={region.freeAbove} className="font-semibold text-ink" />
                        ) : (
                          t('legal.delivery.noFreeThreshold')
                        )}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full border-collapse text-left text-small">
                  <thead className="border-b border-border-subtle bg-surface-muted text-overline uppercase text-ink-muted">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        {t('legal.delivery.regionCol')}
                      </th>
                      <th scope="col" className="px-4 py-3">
                        {t('legal.delivery.timeCol')}
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        {t('legal.delivery.costCol')}
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        {t('legal.delivery.freeAboveCol')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {regions.map((region) => (
                      <tr key={region.id} className="hover:bg-surface-muted/60">
                        <td className="px-4 py-3 font-medium text-ink">
                          {getLocalized(region.name, lang)}
                        </td>
                        <td className="px-4 py-2.5 text-ink-muted">
                          {getRegionTransitLabel(region.id)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-ink tabular-nums">
                          <Money amount={region.shippingCost} />
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-ink tabular-nums">
                          {region.freeAbove ? (
                            <Money amount={region.freeAbove} />
                          ) : (
                            t('legal.delivery.noFreeThreshold')
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {pickupEnabled && <section className="space-y-3 rounded-card border border-border-subtle bg-surface-muted/70 p-5">
            <div className="flex items-center gap-2 font-heading text-h4 text-ink">
              <MapPin className="size-4 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
              <h2>{t('legal.delivery.pickupTitle')}</h2>
            </div>
            <p className="text-small text-ink-muted">
              {t('legal.delivery.pickupDesc')}
            </p>
            <p className="text-small font-medium text-ink">
              {address} · {hours}
            </p>
            <div className="no-print pt-1">
              <Button
                variant="secondary"
                size="sm"
                nativeButton={false}
                render={<Link to="/track-order" />}
              >
                <span>{t('legal.delivery.trackCta')}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </section>}
        </div>
      }
    />
  );
}
