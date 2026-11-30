import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { SparkSpinner } from '../common/SparkSpinner';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-small font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-lumex-amber-grad text-lumex-graphite font-heading font-semibold shadow-soft hover:shadow-card hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98]',
        secondary:
          'bg-white border border-lumex-mist text-lumex-graphite hover:bg-lumex-sand hover:border-lumex-silver shadow-soft',
        ghost:
          'text-lumex-graphite hover:bg-lumex-sand',
        destructive:
          'bg-lumex-error text-white shadow-soft hover:opacity-90 active:scale-[0.98]',
        outline:
          'border border-lumex-mist bg-transparent text-lumex-graphite hover:bg-lumex-sand',
      },
      size: {
        default: 'h-11 px-6 text-base',
        sm: 'h-9 px-3.5 text-small',
        md: 'h-11 px-6 text-base',
        lg: 'h-12 px-7 text-base',
        xs: 'h-8 px-2.5 text-caption',
        icon: 'h-10 w-10',
        'icon-sm': 'h-9 w-9',
        'icon-xs': 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  nativeButton?: boolean;
  render?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, children, disabled, nativeButton: _, render: __, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size: size ?? 'md', className }))}
        disabled={disabled || loading}
        aria-busy={loading}
        {...props}
      >
        {loading && <SparkSpinner size={16} />}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
