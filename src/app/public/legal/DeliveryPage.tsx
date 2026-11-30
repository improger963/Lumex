import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, MapPin } from 'lucide-react';
import { LegalPageLayout } from '../../../components/legal/LegalPageLayout';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/button';
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import { REGIONS } from '../../../lib/constants';
import { legalHy, legalRu } from '../../../lib/legalContent';
import { buildBreadcrumbJsonLd, usePageSeo } from '../../../lib/seo';
import { getLocalized } from '../../../lib/utils';
import type { Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

export function DeliveryPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/legal/delivery`;
  const content = lang === 'ru' ? legalRu.delivery : legalHy.delivery;
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;
  const address = settings
    ? getLocalized(settings.address, lang)
    : t('footer.address');
  const hours = settings
    ? getLocalized(settings.workingHours, lang)
    : t('footer.hours');

  usePageSeo({
    title: content.seoTitle,
    description: content.seoDescription,
    canonical,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: content.title, url: canonical },
    ]),
  });

  return (
    <LegalPageLayout
      title={content.title}
      sections={content.sections}
      extraContent={
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="font-heading text-lg font-semibold text-lumex-graphite sm:text-h3">
              {t('legal.delivery.zonesTitle')}
            </h2>
            <div className="overflow-x-auto rounded-lg border border-lumex-mist bg-white shadow-soft">
              <table className="w-full border-collapse text-left text-small">
                <thead className="border-b border-lumex-mist bg-lumex-sand text-caption font-semibold text-lumex-stone">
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
                <tbody className="divide-y divide-lumex-mist">
                  {regions.map((region) => (
                    <tr key={region.id} className="hover:bg-lumex-sand/30">
                      <td className="px-4 py-2.5 font-medium text-lumex-graphite">
                        {getLocalized(region.name, lang)}
                      </td>
                      <td className="px-4 py-2.5 text-lumex-stone">
                        {region.id === 'yerevan'
                          ? t('legal.delivery.yerevanTime')
                          : t('legal.delivery.marzTime')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-lumex-graphite tabular-nums">
                        <Money amount={region.shippingCost} />
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-lumex-graphite tabular-nums">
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
          </section>

          <section className="rounded-lg border border-lumex-mist bg-lumex-sand/60 p-5 space-y-2.5">
            <div className="flex items-center gap-2 font-heading text-base font-semibold text-lumex-graphite">
              <MapPin className="size-4 text-lumex-graphite" aria-hidden="true" />
              <h2>{t('legal.delivery.pickupTitle')}</h2>
            </div>
            <p className="text-small text-lumex-stone">
              {t('legal.delivery.pickupDesc')}
            </p>
            <p className="text-small font-medium text-lumex-graphite">
              {address} · {hours}
            </p>
            <div className="no-print pt-1">
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link to="/track-order" />}
              >
                <span>{t('legal.delivery.trackCta')}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </section>
        </div>
      }
    />
  );
}
