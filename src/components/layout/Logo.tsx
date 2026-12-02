import { cn } from '@/src/lib/utils';

type LogoProps = {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
};

const sizeMap = {
  sm: {
    text: 'text-base',
    spark: 'size-2.5',
    gap: 'gap-1.5',
  },
  md: {
    text: 'text-[22px]',
    spark: 'size-3',
    gap: 'gap-2',
  },
  lg: {
    text: 'text-3xl',
    spark: 'size-3.5',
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
        'inline-flex shrink-0 items-center font-serif font-medium tracking-[0.22em] uppercase select-none whitespace-nowrap',
        styles.text,
        styles.gap,
        variant === 'light' ? 'text-alabaster-50' : 'text-obsidian-950',
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={cn('shrink-0 text-emerald-500', styles.spark)}
        fill="currentColor"
      >
        <path d="M12 1.5L14.7 9.3L22.5 12L14.7 14.7L12 22.5L9.3 14.7L1.5 12L9.3 9.3L12 1.5Z" />
      </svg>
      <span>LUMEX</span>
    </span>
  );
}
