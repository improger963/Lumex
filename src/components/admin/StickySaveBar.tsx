import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { SparkSpinner } from '../common/SparkSpinner';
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
      aria-label={saveLabel ?? t('admin.common.save')}
      className={cn(
        'sticky bottom-3 z-20 flex flex-col gap-2.5 rounded-card border border-emerald-200 bg-surface/95 p-3.5 shadow-2 backdrop-blur-md safe-bottom-bar sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <p className="text-small font-medium text-ink">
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
        >
          {saving && <SparkSpinner size={16} />}
          <span>{saveLabel ?? t('admin.common.save')}</span>
        </Button>
      </div>
    </div>
  );
}
