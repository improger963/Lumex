import * as React from 'react';
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { SparkSpinner } from '../common/SparkSpinner';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-small font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-lumex-mint-grad text-lumex-graphite font-heading font-semibold shadow-soft hover:shadow-card hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98]',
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
  render?: useRender.RenderProp;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      loading,
      children,
      disabled,
      nativeButton = true,
      render,
      ...props
    },
    ref,
  ) => {
    const isDisabled = Boolean(disabled || loading);
    const content = loading ? (
      <>
        <SparkSpinner size={16} />
        {children}
      </>
    ) : (
      children
    );

    const isNative = render ? nativeButton && typeof render === 'function' : true;

    return useRender({
      defaultTagName: 'button',
      ref,
      render,
      props: mergeProps<'button'>(
        {
          className: cn(
            buttonVariants({ variant, size: size ?? 'md', className }),
            isDisabled && !isNative && 'pointer-events-none opacity-50',
          ),
          ...(isNative ? { disabled: isDisabled } : { 'aria-disabled': isDisabled || undefined }),
          ...(loading ? { 'aria-busy': true } : {}),
          ...(content !== undefined ? { children: content } : {}),
        },
        props,
      ),
    });
  },
);
Button.displayName = 'Button';
