import * as React from 'react';
import { cn } from '../../lib/utils';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';

function Pagination({ className, ...props }: React.ComponentProps<'nav'>) {
  return (
    <nav
      role="navigation"
      aria-label="pagination"
      data-slot="pagination"
      className={cn('mx-auto flex w-full justify-center', className)}
      {...props}
    />
  );
}

function PaginationContent({
  className,
  ...props
}: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn('flex flex-wrap items-center justify-center gap-1', className)}
      {...props}
    />
  );
}

function PaginationItem({ ...props }: React.ComponentProps<'li'>) {
  return <li data-slot="pagination-item" {...props} />;
}

type PaginationLinkProps = {
  isActive?: boolean;
  disabled?: boolean;
} & Pick<React.ComponentProps<typeof Button>, 'size'> &
  React.ComponentProps<'a'>;

function PaginationLink({
  className,
  isActive,
  disabled,
  size = 'icon',
  href,
  onClick,
  children,
  ...props
}: PaginationLinkProps) {
  const sharedClassName = cn(
    'min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 font-mono tabular-nums',
    isActive &&
      'border-obsidian-950 bg-obsidian-950 text-alabaster-50 hover:bg-obsidian-900 hover:text-alabaster-50 shadow-1',
    disabled && 'pointer-events-none cursor-not-allowed opacity-45',
    className,
  );

  if (href) {
    return (
      <Button
        variant={isActive ? 'obsidian' : 'ghost'}
        size={size}
        className={sharedClassName}
        nativeButton={false}
        render={
          <a
            href={href}
            aria-current={isActive ? 'page' : undefined}
            aria-disabled={disabled || undefined}
            tabIndex={disabled ? -1 : undefined}
            data-slot="pagination-link"
            data-active={isActive}
            onClick={onClick}
            {...props}
          />
        }
      >
        {children}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={isActive ? 'obsidian' : 'ghost'}
      size={size}
      disabled={disabled}
      aria-current={isActive ? 'page' : undefined}
      data-slot="pagination-link"
      data-active={isActive}
      className={sharedClassName}
      onClick={
        onClick as unknown as React.MouseEventHandler<HTMLButtonElement>
      }
    >
      {children}
    </Button>
  );
}

function PaginationPrevious({
  className,
  text = 'Previous',
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink
      aria-label={text}
      size="default"
      className={cn('px-3 sm:px-2.5', className)}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" aria-hidden="true" />
      <span className="hidden sm:inline">{text}</span>
    </PaginationLink>
  );
}

function PaginationNext({
  className,
  text = 'Next',
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink
      aria-label={text}
      size="default"
      className={cn('px-3 sm:px-2.5', className)}
      {...props}
    >
      <span className="hidden sm:inline">{text}</span>
      <ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
    </PaginationLink>
  );
}

function PaginationEllipsis({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "flex size-11 sm:size-9 items-center justify-center text-ink-muted [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">More pages</span>
    </span>
  );
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
};
