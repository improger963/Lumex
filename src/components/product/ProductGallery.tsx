import { useState, type KeyboardEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { LUMEX_EASE, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { LumexImage } from '../common/LumexImage';

type ProductGalleryProps = {
  images: string[];
  productName: string;
};

export function ProductGallery({ images, productName }: ProductGalleryProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);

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

  return (
    <div
      className="space-y-4 outline-none"
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label={productName}
    >
      <div className="group/gallery relative overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-50 p-2 shadow-1">
        <div className="relative aspect-square w-full overflow-hidden rounded-xs bg-alabaster-100">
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
              <LumexImage
                src={currentSrc}
                alt={`${productName} (${currentIndex + 1})`}
                priority
                className="h-full w-full"
                imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/gallery:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/gallery:scale-100"
              />
            </motion.div>
          </AnimatePresence>

          {safeImages.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                aria-label={t('product.prevImage')}
                className="absolute top-1/2 left-3 flex size-10 -translate-y-1/2 items-center justify-center rounded-md border border-alabaster-200 bg-alabaster-50/92 text-ink shadow-1 backdrop-blur-sm transition-colors hover:bg-alabaster-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label={t('product.nextImage')}
                className="absolute top-1/2 right-3 flex size-10 -translate-y-1/2 items-center justify-center rounded-md border border-alabaster-200 bg-alabaster-50/92 text-ink shadow-1 backdrop-blur-sm transition-colors hover:bg-alabaster-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <ChevronRight className="size-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {safeImages.length > 1 && (
        <div
          className="grid grid-cols-4 gap-3 sm:grid-cols-6"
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
                  'relative aspect-square overflow-hidden rounded-xs border bg-alabaster-100 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                  isSelected
                    ? 'border-obsidian-950 ring-1 ring-obsidian-950/35'
                    : 'border-alabaster-200 opacity-75 hover:opacity-100',
                )}
              >
                <LumexImage
                  src={imgSrc}
                  alt={`${productName} ${idx + 1}`}
                  className="h-full w-full"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
