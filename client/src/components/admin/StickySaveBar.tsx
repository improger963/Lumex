import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Check, CircleAlert, Save } from 'lucide-react';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { enterExitSlideUp, useLumexVariants } from '../../lib/motion';
import { cn } from '../../lib/utils';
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
  const variants = useLumexVariants(enterExitSlideUp);
  const wasSavingRef = useRef(saving);
  const [savedJustNow, setSavedJustNow] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (wasSavingRef.current && !saving && !dirty) {
      setSavedJustNow(true);
      timer = setTimeout(() => setSavedJustNow(false), 1800);
    }
    if (dirty || saving) {
      setSavedJustNow(false);
    }
    wasSavingRef.current = saving;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [saving, dirty]);

  const showBar = dirty || saving || savedJustNow;
  const keyboardOpen = useVirtualKeyboardOpen(showBar);

  return (
    <AnimatePresence initial={false}>
      {showBar && (
        <motion.div
          key="sticky-save-bar"
          variants={variants}
          initial="hidden"
          animate="visible"
          exit="exit"
          data-admin-chrome
          role="region"
          /* The bar mirrors an action that also exists in the page toolbar, so it is
             named for its purpose: naming it after the button made screen readers
             announce the same label twice. */
          aria-label={savedJustNow ? t('retail.saved') : hint ?? t('admin.perfection.unsavedHint')}
          className={cn(
            'sticky bottom-0 z-20 flex flex-col gap-3 rounded-card border bg-surface/95 p-3 shadow-2 backdrop-blur-md safe-bottom-bar sm:bottom-3 sm:flex-row sm:items-center sm:justify-between sm:p-4',
            savedJustNow ? 'border-lime-300' : 'border-lime-200',
            keyboardOpen && 'hidden sm:flex',
            className,
          )}
        >
          <p role="status" aria-live="polite" className="flex min-w-0 items-center gap-2 text-small font-medium text-ink">
            {savedJustNow ? (
              <Check className="size-5 shrink-0 text-lime-700" aria-hidden="true" />
            ) : (
              <CircleAlert className="size-5 shrink-0 text-lime-700" aria-hidden="true" />
            )}
            <span className="min-w-0 break-words">
              {savedJustNow
                ? t('retail.saved')
                : hint ?? t('admin.perfection.unsavedHint')}
            </span>
          </p>
          {!savedJustNow && (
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
                data-testid="sticky-save-submit"
              >
                {!saving && <Save className="size-4" aria-hidden="true" />}
                <span>{saveLabel ?? t('admin.common.save')}</span>
              </Button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
