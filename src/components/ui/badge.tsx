import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const badgeVariants = cva(
  "group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-pill border border-transparent px-2.5 py-0.5 text-caption font-medium whitespace-nowrap transition-colors focus-visible:border-lumex-amber focus-visible:ring-2 focus-visible:ring-lumex-amber/30 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: 'bg-lumex-amber-soft text-lumex-amber-hover',
        secondary: 'bg-lumex-sand text-lumex-graphite border-lumex-mist',
        status: 'bg-lumex-amber text-lumex-graphite font-semibold',
        success: 'bg-lumex-success/15 text-lumex-success',
        warning: 'bg-lumex-warning/15 text-lumex-warning',
        destructive: 'bg-lumex-error/15 text-lumex-error',
        info: 'bg-lumex-info/15 text-lumex-info',
        outline: 'border-lumex-mist bg-white text-lumex-graphite',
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
