import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { LumexImage } from '../common/LumexImage';
import { useContentTranslator, useMediaMap } from '../../hooks/useContent';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import type {
  HeroSlide,
  HeroSlideFocal,
  HeroSlidesContent,
  MediaAsset,
} from '../../services/types';

/**
 * Premium campaign carousel (Workstream 08A).
 *
 * Presentation only: slides, their schedule window and the rotation settings
 * all come from the CMS aggregate, so nothing here can invent a campaign. The
 * first slide is the only eager image; the rest are lazy so the LCP is not
 * competing with photographs the visitor may never see.
 */

const FADE_DURATION_MS = 600; // art direction: 500–700ms crossfade

const FOCAL_CLASS: Record<HeroSlideFocal, string> = {
  center: 'object-center',
  top: 'object-top',
  bottom: 'object-bottom',
  left: 'object-left',
  right: 'object-right',
};

const ALIGN_CLASS = {
  left: 'items-start text-left',
  center: 'items-center text-center',
  right: 'items-end text-right',
} as const;

function isExternal(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** Internal routes use the router; absolute http(s) links open in a new tab. */
function SlideCta({
  to,
  className,
  tabIndex,
  children,
}: {
  to: string;
  className: string;
  /** Inactive slides stay in the DOM for the crossfade but leave the tab order. */
  tabIndex?: number;
  children: React.ReactNode;
}) {
  if (isExternal(to)) {
    return (
      <a
        href={to}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        tabIndex={tabIndex}
      >
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={className} tabIndex={tabIndex}>
      {children}
    </Link>
  );
}

function useDesktopViewport(): boolean {
  const query = '(min-width: 768px)';
  const [desktop, setDesktop] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setDesktop(event.matches);
    setDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

function slideImage(
  slide: HeroSlide,
  mobile: boolean,
  mediaMap: Record<string, MediaAsset>,
): string {
  const mediaId = mobile
    ? slide.mobileImageMediaId ?? slide.imageMediaId
    : slide.imageMediaId;
  const fromLibrary = mediaId ? mediaMap[mediaId]?.url : undefined;
  const fallbackUrl = mobile
    ? slide.mobileImageUrl ?? slide.imageUrl
    : slide.imageUrl;
  return fromLibrary ?? fallbackUrl ?? '';
}

export function HeroCarousel({
  config,
  slides,
  className,
  forceMobile = false,
}: {
  config: HeroSlidesContent;
  slides: HeroSlide[];
  className?: string;
  /** Admin preview: render the mobile artwork inside a narrow frame. */
  forceMobile?: boolean;
}) {
  const { t } = useTranslation();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();
  const reducedMotion = useLumexReducedMotion();
  const desktopViewport = useDesktopViewport();
  const isDesktop = desktopViewport && !forceMobile;

  const [index, setIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [documentHidden, setDocumentHidden] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const count = slides.length;
  const hasMultiple = count > 1;
  const autoplayMs = Math.max(0, config.autoplayMs ?? 6000);
  const canAutoplay = hasMultiple && autoplayMs > 0 && !reducedMotion;
  const running = canAutoplay && !userPaused && !hovered && !focused && !documentHidden;

  // A slide can disappear (disabled/schedule expired) while the carousel is
  // mounted; clamp instead of rendering a blank frame.
  useEffect(() => {
    setIndex((current) => (current >= count ? 0 : current));
  }, [count]);

  useEffect(() => {
    const onVisibility = () => setDocumentHidden(document.hidden);
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % count);
    }, autoplayMs);
    return () => window.clearTimeout(timer);
  }, [running, autoplayMs, count, index]);

  const goTo = useCallback(
    (next: number) => {
      if (count === 0) return;
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (!hasMultiple) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(index + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(index - 1);
      }
    },
    [goTo, hasMultiple, index],
  );

  const onTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const onTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStartX.current;
    touchStartX.current = null;
    if (start === null || !hasMultiple) return;
    const end = event.changedTouches[0]?.clientX;
    if (typeof end !== 'number') return;
    const delta = end - start;
    if (Math.abs(delta) < 48) return;
    goTo(delta < 0 ? index + 1 : index - 1);
  };

  const activeSlide = slides[index];
  const activeTheme = activeSlide?.textTheme === 'dark' ? 'dark' : 'light';
  const slideMode = config.transition === 'slide';

  if (count === 0) return null;

  return (
    <section
      aria-roledescription={t('home.carousel.roledescription')}
      aria-label={t('home.carousel.label')}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className={cn(
        'relative isolate h-[420px] w-full min-w-0 overflow-hidden rounded-hero bg-obsidian-900 shadow-2 sm:h-[430px] lg:h-[440px]',
        className,
      )}
    >
      <div className="relative h-full w-full">
        {slides.map((slide, slideIndex) => {
          const active = slideIndex === index;
          const heading = tr(slide.heading);
          const description = tr(slide.description);
          const label = tr(slide.label);
          const primaryLabel = tr(slide.primaryCta?.label);
          const secondaryLabel = tr(slide.secondaryCta?.label);
          const imageSrc = slideImage(slide, !isDesktop, mediaMap);
          const theme = slide.textTheme === 'dark' ? 'dark' : 'light';
          const scrimAlpha = Math.min(0.92, Math.max(0, slide.overlayIntensity) / 100);
          const scrimTone =
            theme === 'dark'
              ? 'from-white via-white/70 to-transparent'
              : 'from-obsidian-900 via-obsidian-900/70 to-transparent';
          const sideScrimTone =
            theme === 'dark'
              ? 'from-white via-white/60 to-transparent'
              : 'from-obsidian-900 via-obsidian-900/60 to-transparent';

          return (
            <div
              key={slide.id}
              role="group"
              aria-roledescription={t('home.carousel.slideRole')}
              aria-label={t('home.carousel.slidePosition', {
                index: slideIndex + 1,
                total: count,
              })}
              aria-hidden={!active}
              className={cn(
                'absolute inset-0',
                active ? 'z-10' : 'z-0',
                active ? 'pointer-events-auto' : 'pointer-events-none',
                reducedMotion
                  ? ''
                  : slideMode
                    ? 'transition-transform ease-out will-change-transform'
                    : 'transition-opacity ease-out',
                !slideMode && (active ? 'opacity-100' : 'opacity-0'),
              )}
              style={
                reducedMotion
                  ? undefined
                  : {
                      transitionDuration: `${FADE_DURATION_MS}ms`,
                      ...(slideMode
                        ? { transform: `translateX(${(slideIndex - index) * 100}%)` }
                        : {}),
                    }
              }
            >
              <div aria-hidden="true" className="absolute inset-0">
                <LumexImage
                  src={imageSrc}
                  alt=""
                  width={2400}
                  height={1100}
                  priority={slideIndex === 0}
                  sizes="(max-width: 767px) 100vw, (max-width: 1360px) 75vw, 1020px"
                  className="h-full w-full"
                  imgClassName={cn(
                    'h-full w-full object-cover',
                    FOCAL_CLASS[slide.focal] ?? FOCAL_CLASS.center,
                    !reducedMotion &&
                      active &&
                      'scale-[1.01] transition-transform duration-[1200ms] ease-out',
                  )}
                />
                <div
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-0 bg-gradient-to-t',
                    scrimTone,
                  )}
                  style={{ opacity: scrimAlpha }}
                />
                <div
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-0 hidden bg-gradient-to-r sm:block',
                    sideScrimTone,
                  )}
                  style={{ opacity: Math.min(0.94, scrimAlpha + 0.16) }}
                />
              </div>

              <div
                className={cn(
                  'relative z-10 flex h-full flex-col justify-end gap-4 p-5 sm:justify-center sm:p-8 lg:p-10',
                  ALIGN_CLASS[slide.align] ?? ALIGN_CLASS.left,
                )}
              >
                <div
                  className={cn(
                    'flex w-full max-w-xl flex-col gap-3 sm:max-w-[34rem]',
                    ALIGN_CLASS[slide.align] ?? ALIGN_CLASS.left,
                  )}
                >
                  {label && (
                    <p
                      className={cn(
                        'text-overline uppercase',
                        theme === 'dark' ? 'text-emerald-800' : 'text-emerald-200',
                      )}
                    >
                      {label}
                    </p>
                  )}
                  {heading && (
                    <h2
                      className={cn(
                        'text-balance font-heading text-h2 sm:text-hero',
                        theme === 'dark' ? 'text-ink' : 'text-white',
                      )}
                    >
                      {heading}
                    </h2>
                  )}
                  {description && (
                    <p
                      className={cn(
                        'max-w-[46ch] text-pretty text-small leading-relaxed sm:text-body',
                        theme === 'dark' ? 'text-ink-muted' : 'text-white/90',
                      )}
                    >
                      {description}
                    </p>
                  )}
                  {(slide.primaryCta?.url || slide.secondaryCta?.url) && (
                    <div className="mt-1 flex w-full flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                      {slide.primaryCta?.url && (
                        <SlideCta
                          to={slide.primaryCta.url}
                          tabIndex={active ? undefined : -1}
                          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-emerald-700 px-5 py-2.5 text-center text-small font-bold text-white shadow-1 transition-[background-color,transform] duration-150 hover:bg-emerald-800 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian-900 motion-reduce:transform-none"
                        >
                          <span className="min-w-0 break-words">{primaryLabel}</span>
                          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                        </SlideCta>
                      )}
                      {slide.secondaryCta?.url && (
                        <SlideCta
                          to={slide.secondaryCta.url}
                          tabIndex={active ? undefined : -1}
                          className={cn(
                            'inline-flex min-h-11 items-center justify-center rounded-control px-5 py-2.5 text-center text-small font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                            theme === 'dark'
                              ? 'border border-ink/25 text-ink hover:border-ink/45 hover:bg-white/40'
                              : 'border border-white/45 bg-white/5 text-white backdrop-blur-sm hover:border-white/80 hover:bg-white/15',
                          )}
                        >
                          <span className="min-w-0 break-words">{secondaryLabel}</span>
                        </SlideCta>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {hasMultiple && (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 p-4 sm:p-5">
            <div className="pointer-events-auto flex items-center gap-1.5">
              {slides.map((slide, slideIndex) => {
                const active = slideIndex === index;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => goTo(slideIndex)}
                    aria-label={t('home.carousel.goToSlide', { index: slideIndex + 1 })}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'h-1.5 rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian-900 motion-reduce:transition-none',
                      active
                        ? 'w-8 bg-white'
                        : activeTheme === 'dark'
                          ? 'w-3 bg-ink/30 hover:bg-ink/50'
                          : 'w-3 bg-white/45 hover:bg-white/70',
                    )}
                  >
                    <span className="sr-only">{tr(slide.heading)}</span>
                  </button>
                );
              })}
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5">
              {canAutoplay && (
                <button
                  type="button"
                  onClick={() => setUserPaused((value) => !value)}
                  aria-label={
                    userPaused ? t('home.carousel.resume') : t('home.carousel.pause')
                  }
                  title={userPaused ? t('home.carousel.resume') : t('home.carousel.pause')}
                  className="inline-flex size-9 items-center justify-center rounded-full border border-white/35 bg-obsidian-900/35 text-white backdrop-blur-sm transition-colors duration-150 hover:bg-obsidian-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {userPaused ? (
                    <Play className="size-4" aria-hidden="true" />
                  ) : (
                    <Pause className="size-4" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                aria-label={t('home.carousel.previous')}
                title={t('home.carousel.previous')}
                className="inline-flex size-9 items-center justify-center rounded-full border border-white/35 bg-obsidian-900/35 text-white backdrop-blur-sm transition-colors duration-150 hover:bg-obsidian-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                aria-label={t('home.carousel.next')}
                title={t('home.carousel.next')}
                className="inline-flex size-9 items-center justify-center rounded-full border border-white/35 bg-obsidian-900/35 text-white backdrop-blur-sm transition-colors duration-150 hover:bg-obsidian-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Static branded fallback shown when the carousel has no live slide. */
export function HeroCarouselFallback({
  eyebrow,
  heading,
  subtext,
  primaryLabel,
  primaryUrl,
  secondaryLabel,
  secondaryUrl,
}: {
  eyebrow?: string;
  heading: string;
  subtext?: string;
  primaryLabel: string;
  primaryUrl: string;
  secondaryLabel?: string;
  secondaryUrl?: string;
}) {
  return (
    <section className="relative isolate flex h-[420px] w-full min-w-0 overflow-hidden rounded-hero bg-obsidian-900 text-white shadow-2 sm:h-[430px] lg:h-[440px]">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-lumex-dark-cta"
      />
      <div className="relative z-10 flex h-full flex-col justify-end gap-4 p-5 sm:justify-center sm:p-8 lg:p-10">
        <div className="flex max-w-[34rem] flex-col gap-3">
          {eyebrow && (
            <p className="text-overline uppercase text-emerald-200">{eyebrow}</p>
          )}
          <h2 className="text-balance font-heading text-h2 sm:text-hero">{heading}</h2>
          {subtext && (
            <p className="max-w-[46ch] text-pretty text-small leading-relaxed text-white/85 sm:text-body">
              {subtext}
            </p>
          )}
          <div className="mt-1 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <SlideCta
              to={primaryUrl}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-emerald-700 px-5 py-2.5 text-small font-bold text-white shadow-1 transition-[background-color,transform] duration-150 hover:bg-emerald-800 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-obsidian-900"
            >
              <span className="min-w-0 break-words">{primaryLabel}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </SlideCta>
            {secondaryUrl && secondaryLabel && (
              <SlideCta
                to={secondaryUrl}
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-white/45 bg-white/5 px-5 py-2.5 text-small font-semibold text-white backdrop-blur-sm transition-colors duration-150 hover:border-white/80 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span className="min-w-0 break-words">{secondaryLabel}</span>
              </SlideCta>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
