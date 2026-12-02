import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronDown } from 'lucide-react';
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
import { STUDIO_HERO_IMAGE } from '../../lib/studioImages';

const HomeBelowFold = lazy(() =>
  import('../../components/home/HomeBelowFold').then((m) => ({
    default: m.HomeBelowFold,
  })),
);

const HERO_IMAGE_SRC = STUDIO_HERO_IMAGE;

export function HomePage() {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const heroVariants = useLumexVariants(fadeUp);
  const heroImageVariants = useLumexVariants(imageReveal);
  const { data: settings } = useStoreSettings();

  const heroParallaxRef = useRef<HTMLDivElement | null>(null);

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
    const el = heroParallaxRef.current;
    if (!el) return;
    if (prefersReduced) {
      el.style.transform = '';
      return;
    }

    let rafId = 0;
    const updateParallax = () => {
      rafId = 0;
      const target = heroParallaxRef.current;
      if (!target) return;
      const offset = Math.round(Math.min(window.scrollY, 560) * 0.04 * 10) / 10;
      target.style.transform = `translate3d(0, ${offset}px, 0)`;
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateParallax);
    };

    updateParallax();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, [prefersReduced]);

  const handleScrollToCategories = () => {
    const target = document.getElementById('home-categories');
    if (target) {
      target.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  return (
    <div className="w-full">
      {/* 1. Full-Bleed Obsidian Atelier Hero */}
      <section className="relative flex min-h-[78vh] w-full items-center overflow-hidden border-b border-obsidian-800 bg-obsidian-950 text-alabaster-50 lg:min-h-[84vh]">
        <GrainOverlay opacity={0.045} />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-lumex-emerald-glow"
        />
        <div className="relative z-20 mx-auto w-full max-w-[1360px] px-4 py-14 sm:px-6 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
            <motion.div
              variants={heroVariants}
              initial="hidden"
              animate="visible"
              className="space-y-7 lg:col-span-6"
            >
              <div className="flex items-center gap-3">
                <LineAccent />
                <span className="text-overline uppercase text-accent-brass">
                  {t('home.hero.eyebrow')}
                </span>
              </div>

              <h1 className="font-serif text-[40px] leading-[1.05] font-medium tracking-[-0.02em] text-alabaster-50 sm:text-5xl lg:text-[64px]">
                {t('home.hero.title')}
              </h1>

              <p className="max-w-xl text-lead leading-relaxed text-alabaster-200/85">
                {t('home.hero.subtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Button
                  size="lg"
                  nativeButton={false}
                  render={<Link to="/catalog" />}
                  className="px-8"
                >
                  <Spark size={14} className="text-alabaster-50" />
                  <span>{t('home.hero.ctaCatalog')}</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  nativeButton={false}
                  render={<Link to="/brands" />}
                  className="border-alabaster-300/45 bg-transparent px-7 text-alabaster-50 hover:border-alabaster-50 hover:bg-alabaster-50 hover:text-obsidian-950"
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
                ref={heroParallaxRef}
                className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-2.5 shadow-3 will-change-transform"
              >
                <div className="overflow-hidden rounded-md bg-obsidian-800">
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

        {/* Minimal scroll cue */}
        <motion.button
          type="button"
          onClick={handleScrollToCategories}
          aria-label={t('home.categories.title')}
          animate={prefersReduced ? undefined : { y: [0, 5, 0] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }
          }
          className="absolute bottom-6 left-1/2 z-20 hidden -translate-x-1/2 flex-col items-center gap-1.5 rounded-xs p-2 text-ink-subtle transition-colors hover:text-alabaster-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:flex"
        >
          <span className="h-6 w-px bg-gradient-to-b from-alabaster-300/40 to-emerald-500" />
          <ChevronDown className="size-3.5 text-emerald-500" />
        </motion.button>
      </section>

      <Suspense
        fallback={
          <Section>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="aspect-[4/5] w-full rounded-md lumex-shimmer" />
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
