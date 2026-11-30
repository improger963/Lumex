import { useEffect, useState } from 'react';
import { Wrench } from 'lucide-react';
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
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [src]);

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
          className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-lumex-sand via-lumex-white to-lumex-mist/60 p-4 text-center"
        >
          <div className="flex size-10 items-center justify-center rounded-pill bg-lumex-amber-soft text-lumex-graphite">
            <Wrench className="size-5" aria-hidden="true" />
          </div>
          <span className="line-clamp-2 max-w-[16ch] text-caption font-medium text-lumex-stone">
            {alt}
          </span>
        </div>
      ) : (
        <img
          src={src}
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
