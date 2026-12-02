import { useEffect, useState } from 'react';
import { resolveStudioImageSrc } from '../../lib/studioImages';
import { cn } from '../../lib/utils';

type LumexImageProps = {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  width?: number;
  height?: number;
};

export function LumexImage({
  src,
  alt,
  className,
  imgClassName,
  priority = false,
  width = 800,
  height = 800,
}: LumexImageProps) {
  const resolvedSrc = resolveStudioImageSrc(src);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(!resolvedSrc);
  }, [resolvedSrc]);

  return (
    <div className={cn('relative overflow-hidden bg-lumex-sand', className)}>
      {!loaded && !errored && (
        <div
          aria-hidden="true"
          className="lumex-shimmer bg-lumex-sand absolute inset-0"
        />
      )}

      {errored ? (
        <div
          role="img"
          aria-label={alt}
          className="relative flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden bg-[radial-gradient(circle_at_50%_35%,#FFFFFF_0%,#F2EFE8_68%,#E3DFD6_100%)] p-5 text-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-3 border border-lumex-mist/80"
          />
          <svg
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            className="relative z-10 size-9 text-lumex-graphite/70"
          >
            <circle cx="24" cy="24" r="18" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" />
            <path
              d="M24 10L26.7 21.3L38 24L26.7 26.7L24 38L21.3 26.7L10 24L21.3 21.3L24 10Z"
              fill="#63A668"
            />
          </svg>
          <span className="relative z-10 line-clamp-2 max-w-[18ch] font-serif text-sm font-semibold tracking-tight text-lumex-graphite/80">
            {alt}
          </span>
        </div>
      ) : (
        <img
          src={resolvedSrc}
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
            'h-full w-full object-cover transition-opacity duration-300 motion-reduce:transition-none',
            loaded ? 'opacity-100' : 'opacity-0',
            imgClassName,
          )}
        />
      )}
    </div>
  );
}
