import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { XIcon } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { cn } from '@/src/lib/utils';

/**
 * Width by content complexity. Below `sm` every dialog is a full-bleed
 * 24px-inset surface, so a page never hand-rolls its own `max-w-*` again.
 */
const DIALOG_WIDTH = {
  xs: 'sm:max-w-xs',
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
  '2xl': 'sm:max-w-3xl',
  '3xl': 'sm:max-w-5xl',
} as const;

type DialogWidth = keyof typeof DIALOG_WIDTH;

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 isolate z-(--lumex-z-drawer) bg-graphite-900/45 duration-(--motion-dialog) motion-reduce:animate-none motion-reduce:transition-none supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The dialog shell is one fixed frame with three rows: a `shrink-0` header, a
 * single scrollable body and a `shrink-0` footer. The popup itself never
 * scrolls, so a short dialog cannot grow a scrollbar and a long one never
 * scrolls its own actions out of reach. Bottom safe-area padding lives inside
 * the footer, which is why the shell carries no padding of its own.
 */
function DialogContent({
  className,
  children,
  showCloseButton = true,
  fullScreenMobile = false,
  width = 'md',
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
  fullScreenMobile?: boolean;
  width?: DialogWidth;
}) {
  const { t } = useTranslation();
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-(--lumex-z-drawer) flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog border border-border-subtle bg-surface text-small text-ink shadow-5 outline-none duration-(--motion-dialog) motion-reduce:animate-none motion-reduce:transition-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          fullScreenMobile
            ? 'h-dvh max-h-dvh w-full max-w-none rounded-none sm:h-auto sm:max-h-[calc(100dvh-2.5rem)] sm:w-[calc(100%-2.5rem)] sm:rounded-dialog'
            : cn('sm:max-h-[calc(100dvh-2.5rem)]', DIALOG_WIDTH[width]),
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-2.5 right-2.5 z-10 size-11 rounded-full [&_svg]:size-5"
                size="icon-sm"
              />
            }
          >
            <XIcon className="size-5" aria-hidden="true" />
            <span className="sr-only">{t('common.close')}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        // Right padding clears the 44px close button at every breakpoint.
        'flex shrink-0 flex-col gap-1.5 px-5 pt-[max(1.25rem,env(safe-area-inset-top,0px))] pr-14 pb-3 sm:gap-2 sm:px-6 sm:pt-6 sm:pr-16 sm:pb-4',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The only scroll region of a dialog. `min-h-0` lets it shrink inside the
 * flex shell instead of pushing the footer past the viewport edge.
 */
function DialogBody({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pt-1 pb-5 sm:px-6 sm:pb-6',
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'flex shrink-0 flex-col-reverse gap-2 border-t border-border-subtle bg-surface-muted px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))] sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:py-4 sm:pb-[max(1rem,env(safe-area-inset-bottom,0px))]',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          {t('common.close')}
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'font-heading text-h4 leading-snug font-bold text-ink break-words',
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-small text-ink-muted break-words', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
export type { DialogWidth };
