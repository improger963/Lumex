import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const badgeVariants = cva(
  "group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-pill border border-transparent px-2.5 py-0.5 text-caption font-medium whitespace-nowrap transition-colors focus-visible:border-lumex-amber focus-visible:ring-2 focus-visible:ring-lumex-amber/30 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: 'border-lumex-amber/40 bg-lumex-amber-soft text-lumex-graphite',
        secondary: 'bg-lumex-sand text-lumex-graphite border-lumex-mist',
        status: 'bg-lumex-amber text-lumex-graphite font-semibold',
        success: 'border-lumex-success/35 bg-lumex-success/15 text-lumex-graphite',
        warning: 'border-lumex-warning/35 bg-lumex-warning/15 text-lumex-graphite',
        destructive: 'border-lumex-error/30 bg-lumex-error/15 text-[#8A2B22]',
        info: 'border-lumex-info/35 bg-lumex-info/15 text-lumex-graphite',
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
