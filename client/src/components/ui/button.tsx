import * as React from 'react';
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { SparkSpinner } from '../common/SparkSpinner';

const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control text-small font-semibold transition-[background-color,color,border-color,box-shadow,transform] duration-(--motion-button) motion-reduce:transform-none motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:active:scale-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:translate-y-0 aria-disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /* Bright lime surface, graphite label: white on lime is 1.7:1. */
        default:
          'bg-action text-action-foreground shadow-1 hover:bg-action-hover hover:shadow-2 active:scale-[0.98] disabled:hover:bg-action disabled:hover:shadow-1 aria-disabled:hover:bg-action',
        graphite:
          'bg-graphite-900 text-white shadow-1 hover:bg-graphite-800 hover:shadow-2 active:translate-y-0 active:scale-[0.98]',
        secondary:
          'border border-border-strong bg-surface text-ink shadow-1 hover:border-ink hover:bg-surface-muted active:scale-[0.98] disabled:hover:border-border-strong disabled:hover:bg-surface',
        outline:
          'border border-border-default bg-transparent text-ink hover:border-border-strong hover:bg-surface-soft active:scale-[0.98]',
        ghost:
          'bg-transparent text-ink-muted hover:bg-surface-muted hover:text-ink active:scale-[0.98] disabled:hover:bg-transparent',
        destructive:
          'bg-status-danger text-white shadow-1 hover:opacity-90 active:scale-[0.98]',
      },
      size: {
        default: 'h-11 px-5 text-small',
        sm: 'h-10 px-4 text-small',
        md: 'h-11 px-5 text-small',
        lg: 'h-12 px-7 text-body',
        xs: 'h-9 px-3 text-caption',
        icon: 'size-11 sm:size-10',
        'icon-sm': 'size-11 sm:size-9',
        'icon-xs': 'size-11 sm:size-8',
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
      asChild = false,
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
    let resolvedRender = render;
    let resolvedNativeButton = nativeButton;
    let resolvedChildren = children;

    if (asChild && !resolvedRender && React.isValidElement<{ children?: React.ReactNode }>(children)) {
      resolvedRender = React.cloneElement(children, undefined);
      resolvedNativeButton = false;
      resolvedChildren = children.props.children;
    }

    const content = loading ? (
      <>
        <SparkSpinner size={16} className="text-current" />
        {resolvedChildren}
      </>
    ) : (
      resolvedChildren
    );

    const isNative = resolvedRender ? resolvedNativeButton && typeof resolvedRender === 'function' : true;

    return useRender({
      defaultTagName: 'button',
      ref,
      render: resolvedRender,
      props: mergeProps<'button'>(
        {
          ...{ 'data-slot': 'button' },
          className: cn(
            buttonVariants({ variant, size: size ?? 'md', className }),
            isDisabled &&
              !isNative &&
              'cursor-not-allowed opacity-50 hover:translate-y-0 hover:shadow-1',
          ),
          ...(isNative ? { disabled: isDisabled } : { 'aria-disabled': isDisabled || undefined }),
          ...(loading ? { 'aria-busy': true, 'data-loading': 'true' } : {}),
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
