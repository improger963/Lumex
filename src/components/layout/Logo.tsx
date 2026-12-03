import { cn } from '@/src/lib/utils';

type LogoProps = {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
};

const sizeMap = {
  sm: {
    text: 'text-base',
    badge: 'size-6',
    spark: 'size-3.5',
    gap: 'gap-2',
  },
  md: {
    text: 'text-[20px]',
    badge: 'size-7',
    spark: 'size-4',
    gap: 'gap-2.5',
  },
  lg: {
    text: 'text-2xl',
    badge: 'size-8',
    spark: 'size-4.5',
    gap: 'gap-2.5',
  },
} as const;

export function Logo({
  size = 'md',
  variant = 'dark',
  className,
}: LogoProps) {
  const styles = sizeMap[size];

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
      <span>LUMEX</span>
    </span>
  );
}
