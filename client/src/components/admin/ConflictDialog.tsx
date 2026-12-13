import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ApiError } from '../../services/types';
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

export function isVersionConflictError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 409 && err.code === 'VERSION_CONFLICT';
}

type ConflictDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  latestSummary?: string;
  loading?: boolean;
  onReloadLatest: () => void;
  onOverwrite: () => void;
};

export function ConflictDialog({
  open,
  onOpenChange,
  latestSummary,
  loading = false,
  onReloadLatest,
  onOverwrite,
}: ConflictDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent fullScreenMobile width="lg">
        <DialogHeader>
          <div className="flex items-center gap-2 text-lumex-warning-text">
            <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
            <DialogTitle>{t('admin.perfection.conflictTitle')}</DialogTitle>
          </div>
          <DialogDescription>
            {t('admin.perfection.conflictDescription')}
          </DialogDescription>
        </DialogHeader>

        {latestSummary && (
          <DialogBody className="pt-0">
            <div className="rounded-control border border-border-subtle bg-surface-muted p-3 text-caption text-ink">
              {latestSummary}
            </div>
          </DialogBody>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={loading}
            onClick={() => {
              onReloadLatest();
              onOpenChange(false);
            }}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            <span>{t('admin.perfection.reloadLatest')}</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={loading}
            onClick={() => {
              onOverwrite();
              onOpenChange(false);
            }}
          >
            <span>{t('admin.perfection.overwriteAnyway')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
