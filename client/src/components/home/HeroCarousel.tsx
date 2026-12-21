import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { LumexImage } from '../common/LumexImage';
import { useContentTranslator, useMediaMap } from '../../hooks/useContent';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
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

const FADE_DURATION_MS = MOTION_DURATION.hero * 1000;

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
  headingLevel = 2,
}: {
  config: HeroSlidesContent;
  slides: HeroSlide[];
  className?: string;
  /** Admin preview: render the mobile artwork inside a narrow frame. */
  forceMobile?: boolean;
  /**
   * On the homepage the live campaign headline is the page's only `h1`:
   * the section headings below it are `h2`, so the outline has no gap.
   * Previews and embeds keep the default `h2`.
   */
  headingLevel?: 1 | 2;
}) {
  const { t } = useTranslation();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();
  const reducedMotion = useLumexReducedMotion();
  const desktopViewport = useDesktopViewport();
  const isDesktop = desktopViewport && !forceMobile;

  const [index, setIndex] = useState(0);
  const [slideSeq, setSlideSeq] = useState(0);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [documentHidden, setDocumentHidden] = useState(false);
  const [touchDeltaX, setTouchDeltaX] = useState(0);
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
      setSlideSeq((seq) => seq + 1);
      setIndex((current) => (current + 1) % count);
    }, autoplayMs);
    return () => window.clearTimeout(timer);
  }, [running, autoplayMs, count, index]);

  const goTo = useCallback(
    (next: number) => {
      if (count === 0) return;
      setSlideSeq((seq) => seq + 1);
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
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        goTo(event.key === 'Home' ? 0 : count - 1);
      }
    },
    [goTo, hasMultiple, index, count],
  );

  const onTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
    setTouchDeltaX(0);
  };

  const onTouchMove = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStartX.current;
    if (start === null || !hasMultiple || reducedMotion) return;
    const current = event.touches[0]?.clientX;
    if (typeof current !== 'number') return;
    const delta = Math.max(-14, Math.min(14, (current - start) * 0.15));
    setTouchDeltaX(delta);
  };

  const onTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStartX.current;
    touchStartX.current = null;
    setTouchDeltaX(0);
    if (start === null || !hasMultiple) return;
    const end = event.changedTouches[0]?.clientX;
    if (typeof end !== 'number') return;
    const delta = end - start;
    if (Math.abs(delta) < 48) return;
    goTo(delta < 0 ? index + 1 : index - 1);
  };

  const activeSlide = slides[index] ?? slides[0];
  useEffect(() => {
    if (!activeSlide) return;
    setVisited((previous) => {
      if (previous.has(activeSlide.id)) return previous;
      return new Set([...previous, activeSlide.id]);
    });
  }, [activeSlide?.id]);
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
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className={cn(
        'relative isolate grid h-full w-full min-w-0 overflow-hidden rounded-hero bg-surface-dark shadow-2',
        className,
      )}
    >
      <div
        className="relative grid min-w-0 transition-transform duration-(--motion-instant) ease-out motion-reduce:transition-none"
        style={touchDeltaX !== 0 && !reducedMotion ? { transform: `translateX(${touchDeltaX}px)` } : undefined}
      >
        {slides.map((slide, slideIndex) => {
          const active = slide.id === activeSlide?.id;
          const heading = tr(slide.heading);
          const description = tr(slide.description);
          const label = tr(slide.label);
          const primaryLabel = tr(slide.primaryCta?.label);
          const secondaryLabel = tr(slide.secondaryCta?.label);
          const imageSrc = slideImage(slide, !isDesktop, mediaMap);
          const theme = slide.textTheme === 'dark' ? 'dark' : 'light';
          const hasCopy = Boolean(heading || description || label || primaryLabel || secondaryLabel);
          const scrimAlpha = Math.min(1, Math.max(0, slide.overlayIntensity) / 100);
          // On a phone the label, heading, description and up to two CTAs fill
          // most of the portrait frame, so both scrims carry a density floor:
          // scaling them by `overlayIntensity` alone leaves mid-tone artwork
          // behind the copy and misses WCAG AA. Desktop keeps the authored value.
          const scrimFloor = theme === 'dark' ? 0.92 : 0.8;
          const scrimOpacity = isDesktop ? scrimAlpha : Math.max(scrimAlpha, scrimFloor);
          // Each portrait master reserves its lower two thirds as empty surface:
          // a pale wall for graphite copy, a deep graphite field for white copy.
          // The dark theme therefore holds a dense plate through the copy band
          // and clears the top of the frame, while the light theme keeps a veil
          // across the full height so the white type never meets bare metal.
          const scrimTone =
            theme === 'dark'
              ? 'from-white via-white/97 via-62% to-transparent to-94%'
              : 'from-graphite-900 to-graphite-900/45';
          const sideScrimTone =
            theme === 'dark'
              ? 'from-white via-white/60 to-transparent'
              : 'from-graphite-900 via-graphite-900/75 to-transparent';
          // Only the visible slide can own the `h1`; the rest carry `aria-hidden`
          // and stay `h2`, so the document never exposes more than one `h1`.
          const Heading = headingLevel === 1 && active ? 'h1' : 'h2';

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
                'relative col-start-1 row-start-1 min-w-0',
                active ? 'z-10' : 'z-0',
                active ? 'pointer-events-auto' : 'pointer-events-none',
                reducedMotion
                  ? ''
                  : slideMode
                    ? 'transition-transform ease-out will-change-transform'
                    : 'transition-opacity ease-out',
                (!slideMode || reducedMotion) && (active ? 'opacity-100' : 'opacity-0'),
              )}
              style={
                reducedMotion
                  ? undefined
                  : {
                      transitionDuration: `${FADE_DURATION_MS}ms`,
                      transitionTimingFunction: `cubic-bezier(${LUMEX_EASE.join(',')})`,
                      ...(slideMode
                        ? { transform: `translateX(${(slideIndex - index) * 100}%)` }
                        : {}),
                    }
              }
            >
              <div aria-hidden="true" className="absolute inset-0">
                {(active || visited.has(slide.id)) && <LumexImage
                  src={imageSrc}
                  alt=""
                  missingKind="campaign"
                  width={2400}
                  height={1100}
                  priority={slideIndex === 0}
                  sizes="(max-width: 1023px) 100vw, 1080px"
                  className="h-full w-full"
                  imgClassName={cn(
                    'h-full w-full object-cover',
                    FOCAL_CLASS[slide.focal] ?? FOCAL_CLASS.center,
                    !reducedMotion &&
                      active &&
                      'scale-[1.01] transition-transform duration-(--motion-hero) ease-out',
                  )}
                />}
                {hasCopy && <div
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-0',
                    !isDesktop ? 'bg-gradient-to-t' : slide.align === 'right' ? 'bg-gradient-to-l' : 'bg-gradient-to-r',
                    isDesktop ? sideScrimTone : scrimTone,
                    slide.align === 'center' && isDesktop && 'bg-gradient-to-t',
                  )}
                  style={{ opacity: scrimOpacity }}
                />}
              </div>

              <div
                className={cn(
                  'relative z-10 flex h-full flex-col gap-4',
                  isDesktop ? 'min-h-[460px] justify-center p-8 lg:p-10' : 'min-h-[380px] justify-end p-5',
                  hasMultiple && (isDesktop ? 'pb-24 lg:pb-24' : 'pb-24'),
                  ALIGN_CLASS[slide.align] ?? ALIGN_CLASS.left,
                )}
              >
                <motion.div
                  key={active && slideSeq > 0 ? `slide-copy-${slide.id}-${slideSeq}` : `slide-copy-${slide.id}`}
                  initial={
                    active && slideSeq > 0 && !reducedMotion
                      ? { opacity: 0, y: 8 }
                      : false
                  }
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: reducedMotion ? 0 : MOTION_DURATION.component,
                    ease: LUMEX_EASE,
                  }}
                  className={cn(
                    'flex w-full flex-col gap-4',
                    isDesktop ? 'max-w-[54%] min-w-[min(22rem,100%)]' : 'max-w-lg',
                    ALIGN_CLASS[slide.align] ?? ALIGN_CLASS.left,
                  )}
                >
                  {label && (
                    <p
                      className={cn(
                        'text-caption font-semibold',
                        theme === 'dark' ? 'text-ink' : 'text-lime-400',
                        // On a phone the eyebrow reaches the part of the frame the
                        // scrim no longer covers, so it carries its own surface.
                        theme === 'dark' && !isDesktop
                          ? 'inline-flex w-fit rounded-small bg-white/85 px-2.5 py-1'
                          : undefined,
                      )}
                    >
                      {label}
                    </p>
                  )}
                  {heading && (
                    <Heading
                      className={cn(
                        'text-balance font-heading text-hero',
                        theme === 'dark' ? 'text-ink' : 'text-white',
                      )}
                    >
                      {heading}
                    </Heading>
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
                    <div className={cn('mt-2 flex w-full flex-wrap gap-3', isDesktop ? 'items-center' : 'flex-col')}>
                      {slide.primaryCta?.url && (
                        <SlideCta
                          to={slide.primaryCta.url}
                          tabIndex={active ? undefined : -1}
                          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-lime-400 px-5 py-2.5 text-center text-small font-bold text-graphite-900 shadow-1 transition-[background-color,transform] duration-(--motion-button) hover:bg-graphite-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-900 motion-reduce:transform-none"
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
                            'inline-flex min-h-11 items-center justify-center rounded-control px-5 py-2.5 text-center text-small font-semibold transition-colors duration-(--motion-button) active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600 motion-reduce:transform-none',
                            theme === 'dark'
                              ? 'border border-ink/25 text-ink hover:border-ink/45 hover:bg-white/40'
                              : 'border border-white/45 bg-white/5 text-white hover:border-white/80 hover:bg-white/15',
                          )}
                        >
                          <span className="min-w-0 break-words">{secondaryLabel}</span>
                        </SlideCta>
                      )}
                    </div>
                  )}
                </motion.div>
              </div>
            </div>
          );
        })}
      </div>

      {hasMultiple && (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 p-4 sm:p-5">
            <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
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
                      'relative h-11 w-11 shrink-0 rounded-small px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
                      activeTheme === 'dark' ? 'text-ink' : 'text-white',
                    )}
                  >
                    <span aria-hidden="true" className="relative block h-0.5 overflow-hidden rounded-full bg-current/30">
                      {active && <span
                        key={`${slide.id}-${running}`}
                        className={cn('absolute inset-0 origin-left bg-current', running && 'animate-[lumex-campaign-progress_linear_forwards] motion-reduce:animate-none')}
                        style={{ animationDuration: `${autoplayMs}ms` }}
                      />}
                    </span>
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
                  aria-pressed={userPaused}
                  aria-label={
                    userPaused ? t('home.carousel.resume') : t('home.carousel.pause')
                  }
                  title={userPaused ? t('home.carousel.resume') : t('home.carousel.pause')}
                  className="inline-flex size-11 items-center justify-center rounded-full border border-white/35 bg-surface-dark/70 text-white transition-[background-color,transform] duration-(--motion-button) hover:bg-surface-dark active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none motion-reduce:transform-none"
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
                className="inline-flex size-11 items-center justify-center rounded-full border border-white/35 bg-surface-dark/70 text-white transition-[background-color,transform] duration-(--motion-button) hover:bg-surface-dark active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transform-none"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                aria-label={t('home.carousel.next')}
                title={t('home.carousel.next')}
                className="inline-flex size-11 items-center justify-center rounded-full border border-white/35 bg-surface-dark/70 text-white transition-[background-color,transform] duration-(--motion-button) hover:bg-surface-dark active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transform-none"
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
  imageSrc,
  headingLevel = 2,
}: {
  imageSrc: string;
  eyebrow?: string;
  heading: string;
  subtext?: string;
  primaryLabel: string;
  primaryUrl: string;
  secondaryLabel?: string;
  secondaryUrl?: string;
  /** Matches `HeroCarousel`: the homepage headline carries the page `h1`. */
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <section className="relative isolate flex h-full min-h-[380px] w-full min-w-0 overflow-hidden rounded-hero bg-surface-dark text-white shadow-2 lg:min-h-[460px]">
      <div aria-hidden="true" className="absolute inset-0">
        {imageSrc && <LumexImage src={imageSrc} alt="" priority missingKind="campaign" width={2400} height={1100} sizes="(max-width: 1023px) 100vw, 1080px" className="h-full w-full" imgClassName="object-right" />}
        <div className="absolute inset-0 bg-gradient-to-r from-surface-dark/95 via-surface-dark/60 to-transparent" />
      </div>
      <div className="relative z-10 flex w-full flex-col justify-center gap-4 p-5 sm:p-8 lg:p-10">
        <div className="flex max-w-xl flex-col gap-4 lg:max-w-[54%]">
          {eyebrow && (
            <p className="text-caption font-semibold text-lime-400">{eyebrow}</p>
          )}
          <Heading className="text-balance font-heading text-hero">{heading}</Heading>
          {subtext && (
            <p className="max-w-[46ch] text-pretty text-small leading-relaxed text-white/85 sm:text-body">
              {subtext}
            </p>
          )}
          <div className="mt-1 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            {primaryUrl && primaryLabel && <SlideCta
              to={primaryUrl}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-lime-400 px-5 py-2.5 text-small font-bold text-graphite-900 shadow-1 transition-[background-color,transform] duration-(--motion-button) hover:bg-graphite-900 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-900 motion-reduce:transition-none motion-reduce:transform-none"
            >
              <span className="min-w-0 break-words">{primaryLabel}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </SlideCta>}
            {secondaryUrl && secondaryLabel && (
              <SlideCta
                to={secondaryUrl}
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-white/45 bg-white/5 px-5 py-2.5 text-small font-semibold text-white transition-colors duration-(--motion-button) hover:border-white/80 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none motion-reduce:transform-none"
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
