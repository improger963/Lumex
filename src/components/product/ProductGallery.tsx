import { useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { LUMEX_EASE, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { LumexImage } from '../common/LumexImage';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';

type ProductGalleryProps = {
  images: string[];
  productName: string;
};

export function ProductGallery({ images, productName }: ProductGalleryProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const safeImages = images.length > 0 ? images : [''];
  const currentIndex = Math.min(activeIndex, safeImages.length - 1);
  const currentSrc = safeImages[currentIndex] ?? '';

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + safeImages.length) % safeImages.length);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % safeImages.length);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (safeImages.length <= 1) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    }
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (safeImages.length <= 1 || !touchStartRef.current) return;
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
      className="space-y-4 outline-none"
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label={productName}
    >
      <div
        className="group/gallery relative overflow-hidden rounded-hero border border-border-subtle bg-surface p-3 shadow-1 sm:p-4"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-card bg-surface sm:aspect-square">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentSrc || currentIndex}
              initial={prefersReduced ? false : { opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0 }}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : { duration: 0.25, ease: LUMEX_EASE }
              }
              className="h-full w-full"
            >
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label={productName}
                className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
              >
                <LumexImage
                  src={currentSrc}
                  alt={`${productName} (${currentIndex + 1})`}
                  fit="contain"
                  sizes="(max-width: 1024px) 92vw, 580px"
                  priority
                  className="h-full w-full"
                  imgClassName="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/gallery:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/gallery:scale-100"
                />
              </button>
            </motion.div>
          </AnimatePresence>

          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={productName}
            className="absolute right-3 bottom-3 z-10 flex size-10 items-center justify-center rounded-full border border-border-subtle bg-surface/95 text-ink shadow-1 backdrop-blur-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
          >
            <ZoomIn className="size-4" aria-hidden="true" />
          </button>

          {safeImages.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label={t('product.prevImage')}
                className="absolute top-1/2 left-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface/95 text-ink shadow-2 backdrop-blur-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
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
                className="absolute top-1/2 right-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface/95 text-ink shadow-2 backdrop-blur-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 [@media(pointer:coarse)]:size-11"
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
          className="flex items-center justify-center gap-1 sm:hidden"
          role="tablist"
          aria-label={productName}
        >
          {safeImages.map((imgSrc, idx) => {
            const isSelected = idx === currentIndex;
            return (
              <button
                key={`dot-${imgSrc}-${idx}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`${productName} ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                className="inline-flex size-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <span
                  className={cn(
                    'h-2 rounded-full transition-all',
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
          className="hidden grid-cols-5 gap-3 sm:grid lg:grid-cols-6"
          role="listbox"
          aria-label={productName}
        >
          {safeImages.map((imgSrc, idx) => {
            const isSelected = idx === currentIndex;
            return (
              <button
                key={`${imgSrc}-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                aria-label={`${productName} ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                className={cn(
                  'relative aspect-square overflow-hidden rounded-control border-2 bg-surface transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                  isSelected
                    ? 'border-emerald-600 ring-2 ring-emerald-500/25'
                    : 'border-border-subtle opacity-75 hover:opacity-100',
                )}
              >
                <LumexImage
                  src={imgSrc}
                  alt={`${productName} ${idx + 1}`}
                  fit="contain"
                  sizes="96px"
                  className="h-full w-full"
                />
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent
          fullScreenMobile
          className="max-w-3xl border-border-subtle bg-surface p-3 sm:p-5"
        >
          <DialogTitle className="sr-only">{productName}</DialogTitle>
          <div
            className="relative flex flex-1 items-center justify-center overflow-hidden rounded-card bg-surface-muted"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="aspect-square w-full max-h-[75dvh]">
              <LumexImage
                src={currentSrc}
                alt={`${productName} (${currentIndex + 1})`}
                className="h-full w-full"
                imgClassName="object-contain"
              />
            </div>

            {safeImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t('product.prevImage')}
                  className="absolute top-1/2 left-3 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface/95 text-ink shadow-2 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t('product.nextImage')}
                  className="absolute top-1/2 right-3 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface/95 text-ink shadow-2 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
          </div>
          {safeImages.length > 1 && (
            <p className="pt-2 text-center font-sans text-caption font-semibold text-ink-muted tabular-nums">
              {currentIndex + 1} / {safeImages.length}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
