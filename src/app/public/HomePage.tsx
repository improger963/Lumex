import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { GrainOverlay } from '../../components/common/GrainOverlay';
import { LineAccent } from '../../components/common/LineAccent';
import { LumexImage } from '../../components/common/LumexImage';
import { Section } from '../../components/common/Section';
import { Spark } from '../../components/common/Spark';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  fadeUp,
  imageReveal,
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

import heroToolsImg from '../../assets/images/hero_lumex_tools_1796067151938.jpg';

const HERO_IMAGE_SRC = heroToolsImg;

export function HomePage() {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const heroVariants = useLumexVariants(fadeUp);
  const heroImageVariants = useLumexVariants(imageReveal);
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
      const offset = Math.min(window.scrollY, 600) * 0.05;
      setParallaxY(Math.round(offset * 10) / 10);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [prefersReduced]);

  return (
    <div className="w-full">
      {/* 1. Hero */}
      <section className="relative min-h-[80vh] w-full overflow-hidden border-b border-lumex-mist bg-lumex-white-grad flex items-center">
        <GrainOverlay opacity={0.03} />
        <div className="relative z-20 mx-auto max-w-[1280px] px-4 py-20 sm:px-6 lg:py-28 w-full">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
            <motion.div
              variants={heroVariants}
              initial="hidden"
              animate="visible"
              className="space-y-6 lg:col-span-6"
            >
              <div className="flex items-center gap-2">
                <LineAccent />
                <span className="text-eyebrow uppercase text-lumex-mint-deep font-semibold">
                  {t('home.hero.eyebrow')}
                </span>
              </div>
              <h1 className="font-heading text-4xl font-bold tracking-tight text-lumex-graphite sm:text-6xl lg:text-display-xl">
                {t('home.hero.title')}
              </h1>
              <p className="max-w-xl text-lead text-lumex-stone">
                {t('home.hero.subtitle')}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Button
                  size="lg"
                  nativeButton={false}
                  render={<Link to="/catalog" />}
                  className="bg-lumex-mint-grad text-lumex-graphite font-heading font-bold hover:shadow-card"
                >
                  <Spark size={16} />
                  <span>{t('home.hero.ctaCatalog')}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  nativeButton={false}
                  render={<Link to="/brands" />}
                >
                  {t('home.hero.ctaBrands')}
                </Button>
              </div>
            </motion.div>

            <motion.div
              variants={heroImageVariants}
              initial="hidden"
              animate="visible"
              className="lg:col-span-6"
            >
              <div
                style={
                  prefersReduced
                    ? undefined
                    : { transform: `translate3d(0, ${parallaxY}px, 0)` }
                }
                className="lumex-mask-lg overflow-hidden border border-lumex-mist bg-white shadow-float will-change-transform"
              >
                <LumexImage
                  src={HERO_IMAGE_SRC}
                  alt={t('home.hero.imageAlt')}
                  width={960}
                  height={720}
                  priority
                  className="aspect-[4/3] w-full"
                  imgClassName="transition-transform duration-700 hover:scale-105"
                />
              </div>
            </motion.div>
          </div>
        </div>

        {/* Scroll indicator */}
        <motion.div
          aria-hidden="true"
          animate={prefersReduced ? undefined : { y: [0, 6, 0] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
          }
          className="pointer-events-none absolute bottom-5 left-1/2 z-20 hidden -translate-x-1/2 flex-col items-center gap-1 text-lumex-stone sm:flex"
        >
          <span className="flex h-7 w-4 items-start justify-center rounded-pill border border-lumex-silver/80 p-1">
            <span className="h-1.5 w-1 rounded-pill bg-lumex-mint" />
          </span>
          <ChevronDown className="size-3.5 text-lumex-mint-deep" />
        </motion.div>
      </section>

      <Suspense
        fallback={
          <Section>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="aspect-[4/3] w-full rounded-2xl lumex-shimmer" />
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
