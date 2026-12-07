import { useLayoutEffect, useRef, useState } from 'react';
import { getStudioImageSrcSet, resolveStudioImageSrc } from '../../lib/studioImages';
import { cn } from '../../lib/utils';

type LumexImageProps = {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  fit?: 'cover' | 'contain';
  sizes?: string;
  width?: number;
  height?: number;
};

export function LumexImage({
  src,
  alt,
  className,
  imgClassName,
  priority = false,
  fit = 'cover',
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 400px',
  width = 800,
  height = 800,
}: LumexImageProps) {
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

  return (
    <div className={cn('relative overflow-hidden bg-surface-muted', className)}>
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
          className="lumex-fallback-surface relative flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden p-5 text-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-3 rounded-card border border-border-subtle"
          />
          <svg
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            className="relative z-10 size-9 text-ink-muted"
          >
            <circle cx="24" cy="24" r="18" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" />
            <path
              d="M24 10L26.7 21.3L38 24L26.7 26.7L24 38L21.3 26.7L10 24L21.3 21.3L24 10Z"
              className="text-emerald-600"
              fill="currentColor"
            />
          </svg>
          <span className="relative z-10 line-clamp-2 max-w-[18ch] font-heading text-small font-semibold tracking-tight text-ink">
            {alt}
          </span>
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
            'h-full w-full transition-opacity duration-300 motion-reduce:transition-none',
            fit === 'contain' ? 'object-contain p-3 sm:p-4' : 'object-cover',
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
