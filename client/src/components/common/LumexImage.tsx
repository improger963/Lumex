import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ImageIcon, ImageOff, LayoutGrid, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getStudioImageSrcSet, resolveStudioImageSrc } from '../../lib/studioImages';
import { cn } from '../../lib/utils';

/** What the frame stands for, so an empty frame names the missing thing. */
type MissingArtworkKind = 'product' | 'category' | 'campaign';

type LumexImageProps = {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  fit?: 'cover' | 'contain';
  /**
   * Inset applied to a `contain` image so a framed subject can fill more of the
   * box (e.g. dense admin tables). Only used with `fit="contain"`; the default
   * keeps the established gallery spacing.
   */
  containPad?: string;
  /**
   * Frame background. `muted` keeps the established grey surface; `white` paints
   * a pure-white frame and carries through to the shimmer and the fallback
   * surface, which both read `--lumex-frame-bg`. Used by the product cards and
   * the admin directory, where the artwork has to sit edge-to-edge on white.
   */
  surface?: 'muted' | 'white';
  sizes?: string;
  width?: number;
  height?: number;
  fallbackIcon?: LucideIcon;
  /**
   * Distinguishes a SKU without photography from a category or campaign frame
   * still in production. A failed download always wins over this hint.
   */
  missingKind?: MissingArtworkKind;
};

const MISSING_KIND: Record<
  MissingArtworkKind,
  { icon: LucideIcon; label: string }
> = {
  product: { icon: ImageOff, label: 'common.imageMissingProduct' },
  category: { icon: LayoutGrid, label: 'common.imageMissingCategory' },
  campaign: { icon: ImageIcon, label: 'common.imageMissingCampaign' },
};

export function LumexImage({
  src,
  alt,
  className,
  imgClassName,
  priority = false,
  fit = 'cover',
  containPad = 'p-3 sm:p-4',
  surface = 'muted',
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 400px',
  width = 800,
  height = 800,
  fallbackIcon,
  missingKind,
}: LumexImageProps) {
  const { t } = useTranslation();
  const resolvedSrc = resolveStudioImageSrc(src);
  const srcSet = getStudioImageSrcSet(resolvedSrc);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(() => !resolvedSrc);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // A cached image can finish decoding before the load handler is attached, so
  // the `load` event never fires and the frame stays transparent. Reconcile
  // against the element's own state on every source change - and do it before
  // paint: as a passive effect the fade-in marker only landed after another
  // commit, which delayed the LCP paint by a measured 0.4-1.0s behind the image
  // itself (the largest element stayed at `opacity-0` until then).
  useLayoutEffect(() => {
    const node = imgRef.current;
    setErrored(!resolvedSrc);
    setLoaded(Boolean(node?.complete && node.naturalWidth > 0));
  }, [resolvedSrc]);

  const showFallback = errored || !resolvedSrc;
  // One variable drives every surface behind the artwork, so a white frame stays
  // white while the image loads and when it is missing.
  const frameStyle =
    surface === 'white'
      ? ({ '--lumex-frame-bg': 'var(--surface)' } as CSSProperties)
      : undefined;
  // A URL that arrived and then failed is a delivery problem, not an editorial
  // gap, so it gets its own message instead of "photography is coming".
  const loadFailed = errored && Boolean(resolvedSrc);
  const missing = missingKind ? MISSING_KIND[missingKind] : undefined;
  const FallbackIcon = fallbackIcon ?? missing?.icon ?? ImageOff;
  const fallbackLabel = loadFailed
    ? t('common.imageLoadFailed')
    : missing
      ? t(missing.label)
      : t('common.imageMissing');
  const showFallbackLabel = loadFailed || Boolean(missingKind);

  return (
    <div
      style={frameStyle}
      className={cn(
        '@container relative overflow-hidden',
        surface === 'white' ? 'bg-surface' : 'bg-surface-muted',
        className,
      )}
    >
      {!loaded && !showFallback && (
        <div
          aria-hidden="true"
          className="lumex-shimmer absolute inset-0 bg-surface-muted"
        />
      )}

      {showFallback ? (
        <div
          role="img"
          aria-label={alt}
          className="lumex-fallback-surface relative flex h-full w-full flex-col items-center justify-center gap-1 overflow-hidden p-1.5 text-center @[112px]:gap-3 @[112px]:p-5"
        >
          <FallbackIcon aria-hidden="true" className="size-5 shrink-0 text-ink-muted @[112px]:size-9" strokeWidth={1.25} />
          {showFallbackLabel && (
            // The responsive visibility lives on the wrapper: `@[112px]:block` on
            // the same element as `line-clamp-2` replaced its `display:-webkit-box`
            // and the label grew to three lines, so cards lost their fixed height.
            <span
              aria-hidden="true"
              className="hidden max-w-[20ch] text-caption text-ink-muted @[112px]:block"
            >
              <span className="line-clamp-2">{fallbackLabel}</span>
            </span>
          )}
        </div>
      ) : (
        <img
          ref={imgRef}
          src={resolvedSrc}
          srcSet={srcSet}
          sizes={srcSet ? sizes : undefined}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          fetchPriority={priority ? 'high' : undefined}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          className={cn(
            'h-full w-full transition-opacity duration-(--motion-image) motion-reduce:transition-none',
            fit === 'contain' ? cn('object-contain', containPad) : 'object-cover',
            // Above-the-fold/LCP images paint the moment the decoder hands them
            // over instead of waiting for a state change; the shimmer behind them
            // already covers the not-yet-decoded frame.
            loaded || priority ? 'opacity-100' : 'opacity-0',
            imgClassName,
          )}
        />
      )}
    </div>
  );
}
