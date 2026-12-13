import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const badgeVariants = cva(
  'group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0 font-sans text-caption font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:ring-offset-2 [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'border-lime-200 bg-lime-50 text-lime-700',
        secondary: 'border-border-subtle bg-surface-muted text-ink-muted',
        status: 'border-lime-700 bg-lime-400 text-graphite-900',
        discount: 'border-lime-200 bg-lime-100 text-ink font-bold',
        premium: 'border-lime-300/40 bg-surface-dark text-lime-400',
        success: 'border-status-success/20 bg-status-success-soft text-status-success',
        warning: 'border-status-warning/25 bg-status-warning-soft text-lumex-warning-text',
        destructive: 'border-status-danger/25 bg-status-danger-soft text-lumex-error-text',
        info: 'border-status-info/25 bg-status-info-soft text-lumex-info-text',
        outline: 'border-border-strong bg-surface text-ink',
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
