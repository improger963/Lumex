import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { LumexImage } from '../../components/common/LumexImage';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  fadeUp,
  useLumexReducedMotion,
  useLumexVariants,
} from '../../lib/motion';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  usePageSeo,
} from '../../lib/seo';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

const HERO_IMAGE_SRC = '/src/assets/images/hero_lumex_tools_1796067151938.jpg';

export function HomePage() {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const heroVariants = useLumexVariants(fadeUp);
  const { data: settings } = useStoreSettings();

  const [parallaxY, setParallaxY] = useState(0);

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

  useEffect(() => {
    if (prefersReduced) {
      setParallaxY(0);
      return;
    }
    const onScroll = () => {
      const offset = Math.min(window.scrollY, 600) * 0.1;
      setParallaxY(Math.round(offset * 10) / 10);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [prefersReduced]);

  return (
    <div className="w-full">
      {/* 1. Hero */}
      <section className="w-full border-b border-lumex-mist bg-lumex-sand">
        <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <motion.div
              variants={heroVariants}
              initial="hidden"
              animate="visible"
              className="space-y-6 lg:col-span-6"
            >
              <p className="inline-flex items-center gap-2 border-l-2 border-lumex-amber pl-2.5 text-caption font-semibold tracking-wide text-lumex-graphite uppercase">
                {t('home.hero.eyebrow')}
              </p>
              <h1 className="font-heading text-4xl font-bold tracking-tight text-lumex-graphite sm:text-5xl lg:text-display">
                {t('home.hero.title')}
              </h1>
              <p className="max-w-xl text-body text-lumex-stone">
                {t('home.hero.subtitle')}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  nativeButton={false}
                  render={<Link to="/catalog" />}
                >
                  <span>{t('home.hero.ctaCatalog')}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="ghost"
                  nativeButton={false}
                  render={<Link to="/brands" />}
                >
                  {t('home.hero.ctaBrands')}
                </Button>
              </div>
            </motion.div>

            <div className="lg:col-span-6">
              <div
                style={
                  prefersReduced
                    ? undefined
                    : { transform: `translate3d(0, ${parallaxY}px, 0)` }
                }
                className="overflow-hidden rounded-lg border border-lumex-mist bg-white shadow-card will-change-transform"
              >
                <LumexImage
                  src={HERO_IMAGE_SRC}
                  alt={t('home.hero.imageAlt')}
                  width={960}
                  height={720}
                  priority
                  className="aspect-[4/3] w-full"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <Suspense
        fallback={
          <div className="mx-auto max-w-[1280px] space-y-12 px-4 py-16 sm:px-6">
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="aspect-[4/3] w-full rounded-lg" />
              ))}
            </div>
          </div>
        }
      >
        <HomeBelowFold />
      </Suspense>
    </div>
  );
}
