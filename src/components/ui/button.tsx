import * as React from 'react';
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { SparkSpinner } from '../common/SparkSpinner';

const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-small font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:active:scale-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:translate-y-0 aria-disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-lumex-mint-grad text-lumex-graphite font-heading font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_2px_8px_rgba(21,21,19,0.08)] hover:shadow-card hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] disabled:hover:shadow-soft aria-disabled:hover:shadow-soft',
        obsidian:
          'bg-lumex-dark-grad text-white font-heading font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_6px_18px_rgba(21,21,19,0.2)] hover:opacity-95 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98]',
        secondary:
          'bg-white border border-lumex-mist text-lumex-graphite hover:bg-lumex-sand/70 hover:border-lumex-silver disabled:hover:bg-white disabled:hover:border-lumex-mist aria-disabled:hover:bg-white aria-disabled:hover:border-lumex-mist shadow-soft',
        ghost:
          'text-lumex-graphite hover:bg-lumex-sand/80 disabled:hover:bg-transparent aria-disabled:hover:bg-transparent',
        destructive:
          'bg-lumex-error text-white shadow-soft hover:opacity-90 active:scale-[0.98] disabled:hover:opacity-50 aria-disabled:hover:opacity-50',
        outline:
          'border border-lumex-mist bg-white/60 text-lumex-graphite hover:bg-lumex-sand hover:border-lumex-silver disabled:hover:bg-transparent aria-disabled:hover:bg-transparent',
      },
      size: {
        default: 'h-11 px-6 text-small',
        sm: 'h-9 px-4 text-small',
        md: 'h-11 px-6 text-small',
        lg: 'h-12 px-7 text-base',
        xs: 'h-8 px-3 text-caption',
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
            isDisabled &&
              !isNative &&
              'cursor-not-allowed opacity-50 hover:translate-y-0 hover:shadow-soft',
          ),
          ...(isNative ? { disabled: isDisabled } : { 'aria-disabled': isDisabled || undefined }),
          ...(loading ? { 'aria-busy': true } : {}),
          ...(content !== undefined ? { children: content } : {}),
        },
        isDisabled && !isNative
          ? {
              ...props,
              onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
                e.preventDefault();
                e.stopPropagation();
              },
            }
          : props,
      ),
    });
  },
);
Button.displayName = 'Button';
