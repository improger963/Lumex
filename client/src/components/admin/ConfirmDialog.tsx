import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CircleHelp } from 'lucide-react';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Optional body between the header and the actions (inputs, review lists). */
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'destructive';
  loading?: boolean;
  onConfirm: () => void;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
};

/**
 * Canonical confirmation: contextual icon, title and description in the
 * header, actions in the footer. It is deliberately short enough that the body
 * never scrolls; anything longer belongs in a form dialog.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  variant = 'default',
  loading = false,
  onConfirm,
  secondaryAction,
}: ConfirmDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!loading) onOpenChange(next); }}>
      <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!loading}>
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={
                variant === 'destructive'
                  ? 'flex size-11 shrink-0 items-center justify-center rounded-control bg-status-danger-soft text-lumex-error-text'
                  : 'flex size-11 shrink-0 items-center justify-center rounded-control bg-lime-50 text-lime-700'
              }
            >
              {variant === 'destructive' ? (
                <AlertTriangle className="size-5" aria-hidden="true" />
              ) : (
                <CircleHelp className="size-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 space-y-1.5">
              <DialogTitle>{title}</DialogTitle>
              {description &&
                (typeof description === 'string' ? (
                  <DialogDescription>{description}</DialogDescription>
                ) : (
                  <DialogDescription render={<div />}>
                    {description}
                  </DialogDescription>
                ))}
            </div>
          </div>
        </DialogHeader>
        {children && <DialogBody className="pt-0">{children}</DialogBody>}
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {cancelLabel ?? t('admin.common.cancel')}
          </Button>
          {secondaryAction && (
            <Button
              type="button"
              variant="secondary"
              onClick={secondaryAction.onClick}
              disabled={loading}
            >
              {secondaryAction.label}
            </Button>
          )}
          <Button
            type="button"
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={loading}
            loading={loading}
          >
            <span>{confirmLabel ?? t('admin.common.confirm')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
