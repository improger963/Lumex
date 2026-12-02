import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const badgeVariants = cva(
  'group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-xs border border-transparent px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'border-emerald-500/35 bg-emerald-50 text-emerald-700',
        secondary: 'border-alabaster-200 bg-alabaster-100 text-ink',
        status: 'border-emerald-600 bg-emerald-600 text-alabaster-50',
        discount: 'border-accent-brass bg-accent-brass text-obsidian-950 font-semibold',
        success: 'border-emerald-500/35 bg-emerald-100 text-emerald-700',
        warning: 'border-status-warning/35 bg-accent-brass-soft text-obsidian-900',
        destructive: 'border-status-danger/30 bg-status-danger/10 text-status-danger',
        info: 'border-status-info/35 bg-status-info/10 text-status-info',
        outline: 'border-alabaster-300 bg-alabaster-50 text-ink',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function Badge({
  className,
  variant = 'default',
  render,
  ...props
}: useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    render,
    state: {
      slot: 'badge',
      variant,
    },
  });
}

export { Badge, badgeVariants };
