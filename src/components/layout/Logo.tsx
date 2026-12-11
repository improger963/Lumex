import { Sparkle } from 'lucide-react';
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
    text: 'text-h4',
    badge: 'size-7',
    spark: 'size-3',
    gap: 'gap-1.5',
  },
  md: {
    text: 'text-h3',
    badge: 'size-9',
    spark: 'size-4',
    gap: 'gap-2',
  },
  lg: {
    text: 'text-h2',
    badge: 'size-10',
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
        'inline-flex shrink-0 items-center font-heading font-extrabold tracking-[0.02em] uppercase select-none whitespace-nowrap',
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
            'inline-flex shrink-0 items-center justify-center rounded-small border',
            // One star tone across the header badge, the footer variant and the
            // generated app icon, so the mark reads the same everywhere.
            'text-champagne-300',
            variant === 'light' ? 'border-champagne-500/50' : 'border-brand-800 bg-brand-800',
            styles.badge,
          )}
        >
          <Sparkle aria-hidden="true" className={cn('shrink-0', styles.spark)} fill="currentColor" strokeWidth={1} />
        </span>
      )}
      <span>{brandName}</span>
    </span>
  );
}
