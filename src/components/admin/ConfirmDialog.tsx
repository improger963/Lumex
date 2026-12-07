import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CircleHelp } from 'lucide-react';
import { Button } from '../ui/button';
import {
  Dialog,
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

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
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
      <DialogContent className="lumex-admin-surface max-h-[90dvh] sm:max-w-lg" showCloseButton={!loading}>
        <div className={variant === 'destructive' ? 'flex size-11 items-center justify-center rounded-control bg-status-danger-soft text-lumex-error-text' : 'flex size-11 items-center justify-center rounded-control bg-emerald-50 text-emerald-700'}>
          {variant === 'destructive' ? <AlertTriangle className="size-5" aria-hidden="true" /> : <CircleHelp className="size-5" aria-hidden="true" />}
        </div>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description &&
            (typeof description === 'string' ? (
              <DialogDescription>{description}</DialogDescription>
            ) : (
              <DialogDescription render={<div />}>
                {description}
              </DialogDescription>
            ))}
        </DialogHeader>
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
