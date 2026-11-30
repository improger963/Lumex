import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-small font-medium whitespace-nowrap transition-all duration-200 outline-none select-none focus-visible:border-lumex-amber focus-visible:ring-3 focus-visible:ring-lumex-amber/30 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-lumex-error aria-invalid:ring-3 aria-invalid:ring-lumex-error/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-lumex-amber text-lumex-graphite font-semibold shadow-soft hover:bg-lumex-amber-hover hover:-translate-y-0.5 hover:shadow-card',
        outline:
          'border-lumex-mist bg-white text-lumex-graphite hover:bg-lumex-sand hover:border-lumex-silver aria-expanded:bg-lumex-sand',
        secondary:
          'bg-lumex-sand text-lumex-graphite hover:bg-lumex-mist aria-expanded:bg-lumex-mist',
        ghost:
          'text-lumex-graphite hover:bg-lumex-sand aria-expanded:bg-lumex-sand',
        destructive:
          'bg-lumex-error/10 text-lumex-error hover:bg-lumex-error/15 focus-visible:border-lumex-error focus-visible:ring-lumex-error/20',
        link: 'text-lumex-graphite underline-offset-4 hover:underline',
      },
      size: {
        default:
          'h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
        xs: "h-7 gap-1 rounded-sm px-2.5 text-caption [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-sm px-3 text-small [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-11 gap-2 px-6 text-body',
        icon: 'size-10',
        'icon-xs': "size-7 rounded-sm [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8 rounded-sm',
        'icon-lg': 'size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
