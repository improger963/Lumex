import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Home } from 'lucide-react';
import { PageTransition } from '../../components/common/PageTransition';
import { Button } from '../../components/ui/button';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { useLumexReducedMotion } from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';

export function NotFoundPage() {
  const { t } = useTranslation();
  const headingRef = useFocusHeading();
  const prefersReduced = useLumexReducedMotion();

  usePageSeo({
    title: `404 — ${t('notFound.title')} — LUMEX`,
    description: t('pages.notFoundSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  return (
    <PageTransition className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-16 text-center sm:py-24">
      <motion.div
        animate={prefersReduced ? undefined : { y: [-4, 4, -4] }}
        transition={
          prefersReduced
            ? { duration: 0 }
            : { duration: 3, repeat: Infinity, ease: 'easeInOut' }
        }
        className="relative mb-8 flex items-center justify-center"
      >
        <svg
          viewBox="0 0 240 160"
          fill="none"
          aria-hidden="true"
          className="h-40 w-60"
        >
          {/* Soft ambient sand backdrop */}
          <rect
            x="16"
            y="18"
            width="208"
            height="124"
            rx="20"
            className="fill-lumex-sand stroke-lumex-mist"
            strokeWidth="1.5"
          />
          {/* Mint light ray cone */}
          <path
            d="M120 26L68 134H172L120 26Z"
            className="fill-lumex-mint-soft"
            opacity="0.9"
          />
          {/* Light spark */}
          <path
            d="M120 18L124.2 29.8L136 34L124.2 38.2L120 50L115.8 38.2L104 34L115.8 29.8L120 18Z"
            className="fill-lumex-mint"
          />
          {/* Wrench silhouette inside beam */}
          <g transform="translate(88, 62)">
            <path
              d="M52.5 11.2a13 13 0 0 0-17.2 17.2L13.6 50.1a4.5 4.5 0 0 0 6.4 6.4l21.7-21.7a13 13 0 0 0 17.2-17.2l-6.8 6.8-6.4-6.4 6.8-6.8Z"
              className="fill-lumex-graphite"
            />
            <circle cx="17.5" cy="52.6" r="2.2" className="fill-lumex-mint" />
          </g>
          {/* Subtle grid/ruler tick marks */}
          <path
            d="M44 134H196"
            className="stroke-lumex-silver"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </motion.div>

      <p className="font-mono text-4xl font-bold tracking-tight text-lumex-graphite tabular-nums sm:text-5xl">
        404
      </p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 font-serif text-3xl font-semibold text-lumex-graphite outline-none sm:text-h2"
      >
        {t('notFound.title')}
      </h1>
      <p className="mt-2 max-w-md text-body text-lumex-stone">
        {t('notFound.desc')}
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Button size="lg" variant="obsidian" nativeButton={false} render={<Link to="/" />}>
          <Home className="size-4" aria-hidden="true" />
          <span>{t('notFound.ctaHome')}</span>
        </Button>
        <Button
          size="lg"
          variant="secondary"
          nativeButton={false}
          render={<Link to="/catalog" />}
        >
          <span>{t('notFound.ctaCatalog')}</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </PageTransition>
  );
}
