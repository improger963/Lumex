import { Suspense, lazy, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CheckCircle2, ShieldCheck, Truck } from 'lucide-react';
import { LumexImage } from '../../components/common/LumexImage';
import { Section } from '../../components/common/Section';
import { Spark } from '../../components/common/Spark';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  fadeUp,
  imageReveal,
  useLumexVariants,
} from '../../lib/motion';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

const HERO_IMAGE_SRC = STUDIO_HERO_IMAGE;

export function HomePage() {
  const { t } = useTranslation();
  const heroVariants = useLumexVariants(fadeUp);
  const heroImageVariants = useLumexVariants(imageReveal);
  const { data: settings } = useStoreSettings();

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/`;

  const jsonLd = useMemo(() => {
    const sameAs = [
      settings?.socialLinks?.facebook,
      settings?.socialLinks?.instagram,
      settings?.socialLinks?.telegram,
    ].filter((u): u is string => Boolean(u && u.trim().length > 0));

    return [
      buildOrganizationJsonLd({
        name: 'LUMEX',
        url: canonical,
        logo: `${origin}/favicon.svg`,
        telephone: settings?.contactPhone,
        email: settings?.contactEmail,
        sameAs,
      }),
      buildWebSiteJsonLd({
        name: 'LUMEX',
        url: canonical,
        searchUrlTemplate: `${origin}/search?q={search_term_string}`,
      }),
    ];
  }, [canonical, origin, settings]);

  usePageSeo({
    title: t('pages.homeSeoTitle'),
    description: t('pages.homeSeoDesc'),
    canonical,
    ogImage: HERO_IMAGE_SRC,
    jsonLd,
  });

  const trustChips = [
    { icon: ShieldCheck, label: t('home.hero.trustWarranty') },
    { icon: Truck, label: t('home.hero.trustDelivery') },
    { icon: CheckCircle2, label: t('home.hero.trustOriginal') },
  ];

  return (
    <div className="w-full bg-bg-page">
      {/* 1. Light Rounded SaaS Hero Card */}
      <section className="mx-auto max-w-[1320px] px-4 pt-5 pb-6 sm:px-6 sm:pt-8 lg:pb-10">
        <div className="relative overflow-hidden rounded-hero border border-emerald-100 bg-lumex-hero-soft p-6 shadow-2 sm:p-10 lg:p-14">
          <div className="relative z-10 grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <motion.div
              variants={heroVariants}
              initial="hidden"
              animate="visible"
              className="space-y-6 lg:col-span-6"
            >
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-surface px-3.5 py-1.5 text-caption font-semibold text-emerald-800 shadow-1">
                <Spark size={12} className="text-emerald-600" />
                <span>{t('home.hero.eyebrow')}</span>
              </span>

              <h1 className="font-heading text-h1 font-extrabold tracking-[-0.02em] text-ink">
                {t('home.hero.title')}
              </h1>

              <p className="max-w-xl text-lead leading-relaxed text-ink-muted">
                {t('home.hero.subtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  nativeButton={false}
                  render={<Link to="/catalog" />}
                  className="px-7"
                >
                  <span>{t('home.hero.ctaCatalog')}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  nativeButton={false}
                  render={<Link to="/brands" />}
                  className="px-7"
                >
                  {t('home.hero.ctaBrands')}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                {trustChips.map((chip) => {
                  const Icon = chip.icon;
                  return (
                    <span
                      key={chip.label}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface/90 px-3 py-1.5 text-caption font-medium text-ink shadow-1"
                    >
                      <Icon className="size-3.5 text-emerald-600" aria-hidden="true" />
                      <span>{chip.label}</span>
                    </span>
                  );
                })}
              </div>
            </motion.div>

            <motion.div
              variants={heroImageVariants}
              initial="hidden"
              animate="visible"
              className="lg:col-span-6"
            >
              <div className="rounded-card border border-border-subtle bg-surface p-2.5 shadow-3">
                <div className="overflow-hidden rounded-[14px] bg-surface-muted">
                  <LumexImage
                    src={HERO_IMAGE_SRC}
                    alt={t('home.hero.imageAlt')}
                    width={960}
                    height={720}
                    priority
                    className="aspect-[4/3] w-full"
                    imgClassName="transition-transform duration-700 hover:scale-[1.03]"
                  />
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      <Suspense
        fallback={
          <Section>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="aspect-[4/5] w-full rounded-card lumex-shimmer" />
              ))}
            </div>
          </Section>
        }
      >
        <HomeBelowFold />
      </Suspense>
    </div>
  );
}
