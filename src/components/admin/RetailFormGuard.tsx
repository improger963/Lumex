import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from './ConfirmDialog';
import { Button } from '../ui/button';

export const retailSelectClass = 'min-h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';

export function RetailFormGuard({ dirty, busy }: { dirty: boolean; busy: boolean }) {
  const { t } = useTranslation();
  const blocker = useBlocker(dirty || busy);
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, busy]);
  return <ConfirmDialog open={blocker.state === 'blocked'} title={t('retail.unsaved')}
    description={t('retail.unsavedHint')} loading={busy}
    onOpenChange={(open) => { if (!open && blocker.state === 'blocked') blocker.reset(); }}
    onConfirm={() => { if (blocker.state === 'blocked') blocker.proceed(); }} />;
}

export function OperationRecovery({ pending, busy, onRecover }: { pending: boolean; busy: boolean; onRecover: () => void }) {
  const { t } = useTranslation();
  if (!pending) return null;
  return <div role="status" className="space-y-2 rounded-card border border-border-subtle bg-surface-muted p-4">
    <p className="text-small text-ink-muted">{t('retail.recoveryHint')}</p>
    <Button type="button" variant="secondary" disabled={busy} onClick={onRecover}>{t('retail.checkReceipt')}</Button>
  </div>;
}
