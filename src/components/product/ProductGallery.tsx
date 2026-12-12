import { useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { LUMEX_EASE, LUMEX_SPRING, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { resolveStudioImageSrc } from '../../lib/studioImages';
import { cn } from '../../lib/utils';
import { LumexImage } from '../common/LumexImage';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../ui/dialog';

type ProductGalleryProps = {
  images: string[];
  productName: string;
};

export function ProductGallery({ images, productName }: ProductGalleryProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const zoomRegionRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const uniqueImages = [...new Set(images.map(resolveStudioImageSrc).filter((image) => image.trim()))];
  const safeImages = uniqueImages.length > 0 ? uniqueImages : [''];
  const currentIndex = Math.min(activeIndex, safeImages.length - 1);
  const currentSrc = safeImages[currentIndex] ?? '';

  const goPrev = () => {
    setZoomed(false);
    setActiveIndex((currentIndex - 1 + safeImages.length) % safeImages.length);
  };

  const goNext = () => {
    setZoomed(false);
    setActiveIndex((currentIndex + 1) % safeImages.length);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (safeImages.length <= 1) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      goPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      goNext();
    }
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || zoomed) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (zoomed || safeImages.length <= 1 || !touchStartRef.current) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  return (
    <div
      className="min-w-0 space-y-3"
      onKeyDown={handleKeyDown}
      role="group"
      aria-label={productName}
    >
      <div
        className="group/gallery relative overflow-hidden rounded-category bg-surface-warm"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { touchStartRef.current = null; }}
      >
        <div className="relative aspect-square w-full overflow-hidden bg-surface-warm max-lg:max-h-[60dvh]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentSrc || currentIndex}
              initial={prefersReduced ? false : { opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0 }}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : { duration: MOTION_DURATION.image, ease: LUMEX_EASE }
              }
              className="h-full w-full"
            >
              <LumexImage
                src={currentSrc}
                alt={`${productName} (${currentIndex + 1})`}
                fit="contain"
                sizes="(max-width: 1024px) 92vw, 580px"
                priority
                className="h-full w-full bg-surface-warm"
                imgClassName="p-3 sm:p-5 transition-transform duration-(--motion-image) ease-out group-hover/gallery:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/gallery:scale-100"
              />
            </motion.div>
          </AnimatePresence>
          <button
            type="button"
            onClick={(event) => {
              openerRef.current = event.currentTarget;
              setZoomed(false);
              setLightboxOpen(true);
            }}
            aria-label={t('product.openGallery', { name: productName })}
            className="absolute inset-0 z-[5] cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
          />

          <button
            type="button"
            onClick={(event) => {
              openerRef.current = event.currentTarget;
              setZoomed(false);
              setLightboxOpen(true);
            }}
            aria-label={t('product.openGallery', { name: productName })}
            className="absolute right-3 bottom-3 z-10 flex size-10 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
          >
            <ZoomIn className="size-5" aria-hidden="true" />
          </button>

          {safeImages.length > 1 && (
            <>
              <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-surface-muted px-3 py-1 text-caption font-medium text-ink-muted tabular-nums" aria-live="polite" aria-atomic="true">
                {t('product.imagePosition', { current: currentIndex + 1, total: safeImages.length })}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label={t('product.prevImage')}
                className="absolute top-1/2 left-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label={t('product.nextImage')}
                className="absolute top-1/2 right-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
              >
                <ChevronRight className="size-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile swipe pagination dots */}
      {safeImages.length > 1 && (
        <div
          className="flex flex-wrap items-center justify-center gap-1 sm:hidden"
          role="group"
          aria-label={productName}
        >
          {safeImages.map((imgSrc, idx) => {
            const isSelected = idx === currentIndex;
            return (
              <button
                key={`dot-${imgSrc}-${idx}`}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${productName} ${idx + 1}`}
                onClick={() => {
                  setZoomed(false);
                  setActiveIndex(idx);
                }}
                className="inline-flex size-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <span
                  className={cn(
                    'h-2 rounded-full transition-[width] duration-(--motion-button) motion-reduce:transition-none',
                    isSelected ? 'w-6 bg-emerald-600' : 'w-2 bg-border-strong',
                  )}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Tablet / Desktop thumbnail rail */}
      {safeImages.length > 1 && (
        <div
          className="hidden gap-2 overflow-x-auto overscroll-x-contain pb-2 sm:flex"
          role="group"
          aria-label={productName}
        >
          {safeImages.map((imgSrc, idx) => {
            const isSelected = idx === currentIndex;
            return (
              <button
                key={`${imgSrc}-${idx}`}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${productName} ${idx + 1}`}
                onClick={() => {
                  setZoomed(false);
                  setActiveIndex(idx);
                }}
                className={cn(
                  'relative size-20 shrink-0 overflow-hidden rounded-control border bg-surface transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
                  isSelected
                    ? 'border-transparent bg-surface-warm opacity-100'
                    : 'border-border-subtle opacity-75 hover:opacity-100',
                )}
              >
                {isSelected && (
                  <motion.span
                    layoutId={prefersReduced ? undefined : 'pdp-gallery-thumb-ring'}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : LUMEX_SPRING.snappy
                    }
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 rounded-control border-2 border-brand-800"
                  />
                )}
                <LumexImage
                  src={imgSrc}
                  alt={`${productName} ${idx + 1}`}
                  fit="contain"
                  sizes="80px"
                  className="h-full w-full bg-surface"
                  imgClassName="p-1 sm:p-1"
                />
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent
          fullScreenMobile
          showCloseButton={false}
          finalFocus={openerRef}
          onKeyDown={handleKeyDown}
          className="flex flex-col gap-3 overflow-hidden bg-surface p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:h-[min(52rem,calc(100dvh-2rem))] sm:max-w-5xl sm:p-5"
        >
          <div className="flex shrink-0 items-center justify-between gap-3">
            <DialogTitle className="line-clamp-2 min-w-0 text-small">{productName}</DialogTitle>
            <div className="flex shrink-0 gap-2">
              {currentSrc && (
                <button
                  type="button"
                  onClick={() => {
                    setZoomed((value) => !value);
                    if (!zoomed) zoomRegionRef.current?.focus({ preventScroll: true });
                  }}
                  aria-pressed={zoomed}
                  aria-label={zoomed ? t('product.zoomOut') : t('product.zoomIn')}
                  className="inline-flex size-11 items-center justify-center rounded-control bg-surface-muted text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-soft active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  {zoomed ? <ZoomOut className="size-5" aria-hidden="true" /> : <ZoomIn className="size-5" aria-hidden="true" />}
                </button>
              )}
              <DialogClose aria-label={t('common.close')} className="inline-flex size-11 items-center justify-center rounded-control bg-surface-muted text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-soft active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
                <X className="size-5" aria-hidden="true" />
              </DialogClose>
            </div>
          </div>
          <div
            className="relative min-h-0 flex-1 overflow-hidden rounded-card bg-surface"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={() => { touchStartRef.current = null; }}
          >
            <div
              ref={zoomRegionRef}
              className="h-full overflow-auto overscroll-contain rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
              role="region"
              tabIndex={0}
              aria-label={productName}
              onKeyDown={(event) => {
                if (zoomed && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                  event.stopPropagation();
                }
              }}
            >
              <div className={cn('transition-[width,height] duration-(--motion-standard) ease-out motion-reduce:transition-none', zoomed ? 'h-[200%] w-[200%]' : 'h-full w-full')}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={currentSrc || currentIndex}
                    initial={prefersReduced ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={prefersReduced ? undefined : { opacity: 0 }}
                    transition={{
                      duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                      ease: LUMEX_EASE,
                    }}
                    className="h-full w-full"
                  >
                    <LumexImage
                      src={currentSrc}
                      alt={`${productName} (${currentIndex + 1})`}
                      fit="contain"
                      priority
                      sizes="(max-width: 1024px) 100vw, 1024px"
                      className="h-full w-full bg-surface"
                      imgClassName="p-4 sm:p-4"
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {safeImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t('product.prevImage')}
                  className="absolute top-1/2 left-3 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t('product.nextImage')}
                  className="absolute top-1/2 right-3 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
          </div>
          {safeImages.length > 1 && (
            <p className="shrink-0 text-center font-sans text-caption font-semibold text-ink-muted tabular-nums" aria-live="polite" aria-atomic="true">
              {t('product.imagePosition', { current: currentIndex + 1, total: safeImages.length })}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
