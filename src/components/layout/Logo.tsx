import { cn } from '@/src/lib/utils';
import { useSiteBrand } from '../../hooks/useContent';
import { LumexImage } from '../common/LumexImage';

type LogoProps = {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
};

const sizeMap = {
  sm: {
    text: 'text-body',
    badge: 'size-6',
    spark: 'size-3',
    gap: 'gap-2',
  },
  md: {
    text: 'text-price-lg',
    badge: 'size-8',
    spark: 'size-4',
    gap: 'gap-2',
  },
  lg: {
    text: 'text-h2',
    badge: 'size-8',
    spark: 'size-4',
    gap: 'gap-3',
  },
} as const;

export function Logo({
  size = 'md',
  variant = 'dark',
  className,
}: LogoProps) {
  const styles = sizeMap[size];
  const { brandName, logoUrl } = useSiteBrand();

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center font-heading font-extrabold tracking-[-0.03em] uppercase select-none whitespace-nowrap',
        styles.text,
        styles.gap,
        variant === 'light' ? 'text-white' : 'text-ink',
        className,
      )}
    >
      {logoUrl ? (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface shadow-1',
            styles.badge,
          )}
        >
          <LumexImage
            src={logoUrl}
            alt={brandName}
            fit="contain"
            priority
            className="size-full"
            imgClassName="p-0 sm:p-0"
          />
        </span>
      ) : (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-control bg-emerald-600 text-white shadow-1',
            styles.badge,
          )}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={cn('shrink-0', styles.spark)}
            fill="currentColor"
          >
            <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
          </svg>
        </span>
      )}
      <span>{brandName}</span>
    </span>
  );
}
