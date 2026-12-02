import { useTranslation } from 'react-i18next';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { PageTransition } from '../../components/common/PageTransition';
import { Card, CardContent } from '../../components/ui/card';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { buildBreadcrumbJsonLd, usePageSeo } from '../../lib/seo';
import { formatPhone, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function ContactPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/contact`;

  usePageSeo({
    title: `${t('pages.contactTitle')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: t('pages.contactTitle'), url: canonical },
    ]),
  });

  const phone = formatPhone(settings?.contactPhone || t('footer.phone'));
  const email = settings?.contactEmail || t('footer.email');
  const address = settings ? getLocalized(settings.address, lang) : t('footer.address');
  const hours = settings ? getLocalized(settings.workingHours, lang) : t('footer.hours');

  return (
    <PageTransition className="space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('pages.contactTitle') },
        ]}
      />

      <div className="space-y-2.5 border-b border-lumex-mist pb-6">
        <div className="h-[2px] w-7 bg-lumex-mint" aria-hidden="true" />
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
          {t('pages.contactTitle')}
        </h1>
        <p className="max-w-2xl text-lead text-lumex-stone">{t('brand.about')}</p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-lumex-mist/85 bg-white">
          <CardContent className="flex items-start gap-3.5 p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
              <Phone className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-eyebrow uppercase text-lumex-stone">
                {t('auth.phoneLabel')}
              </p>
              <p className="font-mono text-small font-semibold text-lumex-graphite tabular-nums">
                {phone}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-lumex-mist/85 bg-white">
          <CardContent className="flex items-start gap-3.5 p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
              <Mail className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-eyebrow uppercase text-lumex-stone">
                {t('auth.emailLabel')}
              </p>
              <p className="text-small font-semibold text-lumex-graphite">{email}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-lumex-mist/85 bg-white">
          <CardContent className="flex items-start gap-3.5 p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
              <MapPin className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-eyebrow uppercase text-lumex-stone">
                {t('checkout.fields.address')}
              </p>
              <p className="text-small font-semibold text-lumex-graphite">{address}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-lumex-mist/85 bg-white">
          <CardContent className="flex items-start gap-3.5 p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
              <Clock className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-eyebrow uppercase text-lumex-stone">
                {t('pages.workingHours')}
              </p>
              <p className="text-small font-semibold text-lumex-graphite">{hours}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageTransition>
  );
}
