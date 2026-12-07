import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { CircleAlert, Save } from 'lucide-react';
import { Button } from '../ui/button';

type StickySaveBarProps = {
  dirty: boolean;
  saving?: boolean;
  saveLabel?: string;
  cancelLabel?: string;
  hint?: string;
  onCancel?: () => void;
  onSave?: () => void;
  formId?: string;
  extraActions?: ReactNode;
  className?: string;
};

export function StickySaveBar({
  dirty,
  saving = false,
  saveLabel,
  cancelLabel,
  hint,
  onCancel,
  onSave,
  formId,
  extraActions,
  className,
}: StickySaveBarProps) {
  const { t } = useTranslation();

  if (!dirty && !saving) {
    return null;
  }

  return (
    <div
      data-admin-chrome
      role="region"
      /* The bar mirrors an action that also exists in the page toolbar, so it is
         named for its purpose: naming it after the button made screen readers
         announce the same label twice. */
      aria-label={hint ?? t('admin.perfection.unsavedHint')}
      className={cn(
        'sticky bottom-0 z-20 flex flex-col gap-3 rounded-card border border-emerald-200 bg-surface/95 p-3 shadow-2 backdrop-blur-md safe-bottom-bar sm:bottom-3 sm:flex-row sm:items-center sm:justify-between sm:p-4',
        className,
      )}
    >
      <p role="status" className="flex min-w-0 items-center gap-2 text-small font-medium text-ink">
        <CircleAlert className="size-5 shrink-0 text-emerald-700" aria-hidden="true" />
        {hint ?? t('admin.perfection.unsavedHint')}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {extraActions}
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={saving}
          >
            {cancelLabel ?? t('admin.common.cancel')}
          </Button>
        )}
        <Button
          type={onSave ? 'button' : 'submit'}
          form={onSave ? undefined : formId}
          onClick={onSave}
          disabled={saving}
          loading={saving}
          className="min-h-11"
        >
          {!saving && <Save className="size-4" aria-hidden="true" />}
          <span>{saveLabel ?? t('admin.common.save')}</span>
        </Button>
      </div>
    </div>
  );
}
