import { cn } from '@/src/lib/utils';

type LogoProps = {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
};

const sizeMap = {
  sm: {
    text: 'text-base',
    spark: 'size-2',
    gap: 'gap-1',
  },
  md: {
    text: 'text-xl',
    spark: 'size-2.5',
    gap: 'gap-1.5',
  },
  lg: {
    text: 'text-3xl',
    spark: 'size-3',
    gap: 'gap-2',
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
        'inline-flex items-center font-heading font-bold tracking-[0.08em] uppercase select-none whitespace-nowrap shrink-0',
        styles.text,
        styles.gap,
        variant === 'light' ? 'text-white' : 'text-lumex-graphite',
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={cn('shrink-0 text-lumex-amber -translate-y-0.5', styles.spark)}
        fill="currentColor"
      >
        <path d="M12 1.5L14.7 9.3L22.5 12L14.7 14.7L12 22.5L9.3 14.7L1.5 12L9.3 9.3L12 1.5Z" />
      </svg>
      <span>LUMEX</span>
    </span>
  );
}
