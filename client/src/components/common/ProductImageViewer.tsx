import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SyntheticEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useTranslation } from 'react-i18next';
import { ImageOff, X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { useLumexReducedMotion } from '../../lib/motion';
import { getStudioImageSrcSet, resolveStudioImageSrc } from '../../lib/studioImages';
import { cn } from '../../lib/utils';

/**
 * The single, centralized product image viewer (lightbox) for the whole app.
 *
 * Every surface that lets you open a product picture — the storefront gallery and
 * the admin product editors — routes through this one component, so the behaviour
 * is identical everywhere and there is no second, drifting copy of the zoom/pan
 * logic to maintain. It replaces the old oversized, fixed `3xl` dialog that opened
 * almost full-screen with a large letterboxed frame.
 *
 * Design contract (see the brief):
 *  - Compact and centered: the dialog hugs the picture (max 800px wide, 85dvh
 *    tall) instead of reserving a full-screen square, so there is no dead space.
 *  - Aspect adaptive: the stage is measured against the loaded image's intrinsic
 *    ratio, so a tall or wide photo shrinks the modal to fit it.
 *  - `object-fit: contain` — the whole product is shown, never cropped or stretched.
 *  - Zoom + drag-to-pan, gallery prev/next, keyboard, swipe, Escape / outside click.
 *  - Background scroll is locked and the layering matches the shared dialog scale.
 */

const VIEWER_MAX_W = 800;
const VIEWER_MAX_H_RATIO = 0.85; // 85dvh ceiling for the whole dialog
const VIEWER_MARGIN = 16; // mobile screen margin, each side
const HEADER_PX = 48; // compact header reserved out of the 85dvh budget
const ZOOM_SCALE = 2;

type ProductImageViewerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Raw or resolved image URLs; deduped and blank-filtered internally. */
  images: string[];
  /** Controlled starting index; synced back through onIndexChange. */
  index?: number;
  onIndexChange?: (index: number) => void;
  /** Accessible + visible title (usually the product name). */
  title?: string;
  /** Element to focus when the viewer closes (the opener), for a11y. */
  finalFocus?: RefObject<HTMLElement | null>;
};

export function ProductImageViewer({
  open,
  onOpenChange,
  images,
  index = 0,
  onIndexChange,
  title,
  finalFocus,
}: ProductImageViewerProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  const sources = useMemo(
    () => [...new Set((images ?? []).map(resolveStudioImageSrc).filter((src) => src.trim()))],
    [images],
  );

  const clamp = (i: number) => {
    if (sources.length === 0) return 0;
    return ((i % sources.length) + sources.length) % sources.length;
  };

  const [active, setActive] = useState(clamp(index));
  const currentSrc = sources[active] ?? '';
  const hasMultiple = sources.length > 1;

  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [naturalMap, setNaturalMap] = useState<Record<string, { w: number; h: number }>>({});

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : VIEWER_MAX_W,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Keep the internal cursor synced with the external controlled index while open.
  useEffect(() => {
    if (open) setActive(clamp(index));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, index, sources.length]);

  // Fresh image or reopen: start unzoomed, centred, and re-evaluate the load state.
  useEffect(() => {
    setZoomed(false);
    setPan({ x: 0, y: 0 });
    setStatus(currentSrc ? 'loading' : 'error');
  }, [currentSrc, open]);

  // Recompute the fit box when the viewport changes (rotation, window resize).
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stage = useMemo(() => {
    const availW = Math.min(VIEWER_MAX_W, viewport.w - VIEWER_MARGIN * 2);
    const availH = Math.max(160, viewport.h * VIEWER_MAX_H_RATIO - HEADER_PX);
    const natural = naturalMap[currentSrc];
    if (!natural) return { w: Math.min(availW, availH), h: Math.min(availW, availH) };
    const ratio = natural.w / natural.h;
    let w = availW;
    let h = w / ratio;
    if (h > availH) {
      h = availH;
      w = h * ratio;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [currentSrc, naturalMap, viewport]);

  const goPrev = () => {
    const next = clamp(active - 1);
    setActive(next);
    onIndexChange?.(next);
  };
  const goNext = () => {
    const next = clamp(active + 1);
    setActive(next);
    onIndexChange?.(next);
  };

  const toggleZoom = () =>
    setZoomed((value) => {
      if (value) setPan({ x: 0, y: 0 });
      return !value;
    });

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft' && hasMultiple) {
      event.preventDefault();
      event.stopPropagation();
      goPrev();
    } else if (event.key === 'ArrowRight' && hasMultiple) {
      event.preventDefault();
      event.stopPropagation();
      goNext();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setZoomed(true);
    } else if (event.key === '-' || event.key === '_' || event.key === '0') {
      event.preventDefault();
      setZoomed(false);
      setPan({ x: 0, y: 0 });
    }
  };

  // Drag-to-pan while zoomed. Pointer capture keeps the drag alive outside the box.
  const dragOrigin = useRef<{ x: number; y: number; panX: number; panY: number; w: number; h: number } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!zoomed) return;
    dragOrigin.current = {
      x: event.clientX,
      y: event.clientY,
      panX: pan.x,
      panY: pan.y,
      w: stage.w,
      h: stage.h,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current;
    if (!zoomed || !origin) return;
    const maxX = ((ZOOM_SCALE - 1) * origin.w) / 2;
    const maxY = ((ZOOM_SCALE - 1) * origin.h) / 2;
    setPan({
      x: Math.min(Math.max(origin.panX + (event.clientX - origin.x), -maxX), maxX),
      y: Math.min(Math.max(origin.panY + (event.clientY - origin.y), -maxY), maxY),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current) return;
    dragOrigin.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  // Horizontal swipe to navigate (touch only, disabled while zoomed).
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (zoomed || !hasMultiple) {
      touchStart.current = null;
      return;
    }
    const touch = event.touches[0];
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
  };
  const onTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? goNext : goPrev)();
  };

  const handleImgLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const el = event.currentTarget;
    if (el.naturalWidth > 0 && el.naturalHeight > 0) {
      setNaturalMap((map) =>
        map[currentSrc] ? map : { ...map, [currentSrc]: { w: el.naturalWidth, h: el.naturalHeight } },
      );
    }
    setStatus('ready');
  };

  const srcSet = getStudioImageSrcSet(currentSrc);
  const navButton =
    'absolute top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-subtle bg-surface/90 text-ink shadow-2 backdrop-blur-xs transition-[color,background-color,transform] duration-(--motion-button) hover:bg-surface active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          className="fixed inset-0 z-(--lumex-z-drawer) bg-graphite-900/60 backdrop-blur-sm duration-(--motion-dialog) data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none motion-reduce:transition-none"
        />
        <DialogPrimitive.Popup
          finalFocus={finalFocus}
          onKeyDown={handleKeyDown}
          className={cn(
            'fixed top-1/2 left-1/2 z-(--lumex-z-drawer) flex max-h-[85dvh] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-card border border-border-subtle bg-surface text-ink shadow-5 outline-none duration-(--motion-dialog) motion-reduce:animate-none motion-reduce:transition-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          )}
          style={{ width: currentSrc ? stage.w : 'min(88vw, 420px)' }}
        >
          {/* Compact header: title, zoom toggle, close. */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3 py-2">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-small font-medium text-ink">
              {title ?? t('product.openGallery', { name: '' }).trim()}
            </DialogPrimitive.Title>
            <div className="flex shrink-0 items-center gap-1">
              {currentSrc && (
                <button
                  type="button"
                  onClick={toggleZoom}
                  aria-pressed={zoomed}
                  aria-label={zoomed ? t('product.zoomOut') : t('product.zoomIn')}
                  className="inline-flex size-9 items-center justify-center rounded-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-ink active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 [@media(pointer:coarse)]:size-11"
                >
                  {zoomed ? <ZoomOut className="size-4" aria-hidden="true" /> : <ZoomIn className="size-4" aria-hidden="true" />}
                </button>
              )}
              <DialogPrimitive.Close
                aria-label={t('common.close')}
                className="inline-flex size-9 items-center justify-center rounded-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-ink active:scale-95 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 [@media(pointer:coarse)]:size-11"
              >
                <X className="size-4" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Stage: sized to the image, contain-fit, pannable when zoomed. */}
          <div
            className="relative flex shrink-0 items-center justify-center overflow-hidden bg-surface-muted"
            style={{ width: '100%', height: currentSrc ? stage.h : Math.min(stage.h, 320) }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            onTouchCancel={() => {
              touchStart.current = null;
            }}
            onDoubleClick={currentSrc ? toggleZoom : undefined}
          >
            {currentSrc ? (
              <>
                <img
                  key={currentSrc}
                  src={currentSrc}
                  srcSet={srcSet}
                  sizes={`${stage.w}px`}
                  alt={`${title ?? ''} (${active + 1})`}
                  draggable={false}
                  onLoad={handleImgLoad}
                  onError={() => setStatus('error')}
                  className={cn(
                    'block max-h-full max-w-full select-none object-contain transition-opacity duration-(--motion-image) motion-reduce:transition-none',
                    status === 'ready' ? 'opacity-100' : 'opacity-0',
                  )}
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomed ? ZOOM_SCALE : 1})`,
                    transformOrigin: 'center center',
                    cursor: zoomed ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
                    transition:
                      dragging || prefersReduced
                        ? 'none'
                        : `transform ${MOTION_MS.image}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    willChange: 'transform',
                  }}
                />
                {status === 'loading' && (
                  <div aria-hidden="true" className="lumex-shimmer absolute inset-0 bg-surface-muted" />
                )}
                {status === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-ink-muted">
                    <ImageOff className="size-8" aria-hidden="true" strokeWidth={1.25} />
                    <span className="text-caption">{t('common.imageLoadFailed')}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-2 text-ink-muted">
                <ImageOff className="size-8" aria-hidden="true" strokeWidth={1.25} />
                <span className="text-caption">{t('common.imageMissing')}</span>
              </div>
            )}

            {hasMultiple && (
              <>
                <button type="button" onClick={goPrev} aria-label={t('product.prevImage')} className={cn(navButton, 'left-2')}>
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <button type="button" onClick={goNext} aria-label={t('product.nextImage')} className={cn(navButton, 'right-2')}>
                  <ChevronRight className="size-5" aria-hidden="true" />
                </button>
                <span
                  className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-graphite-900/65 px-3 py-1 text-caption font-medium text-ink-inverse tabular-nums backdrop-blur-xs"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {t('product.imagePosition', { current: active + 1, total: sources.length })}
                </span>
              </>
            )}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// A local ms mirror of MOTION_DURATION.image (0.32s) for the inline transform
// transition, which cannot consume the Framer-Motion seconds constant directly.
const MOTION_MS = { image: 320 } as const;
