import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Download, FileJson, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { PresenceFade } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import {
  useAdminExportDatabase,
  useAdminImportDatabase,
} from '../../features/admin';
import { formatDateTime } from '../../lib/utils';
import type { DatabaseBackupPayload, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function BackupPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMutation = useAdminExportDatabase();
  const importMutation = useAdminImportDatabase();

  const [pendingPayload, setPendingPayload] =
    useState<DatabaseBackupPayload | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoredCounts, setRestoredCounts] = useState<Record<
    string,
    number
  > | null>(null);

  const busy = exportMutation.isPending || importMutation.isPending;

  const handleExport = async () => {
    try {
      const payload = await exportMutation.mutateAsync();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lumex-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DatabaseBackupPayload;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.version !== 'number' ||
        !parsed.stores ||
        !Array.isArray(parsed.stores.products) ||
        !Array.isArray(parsed.stores.users)
      ) {
        toast.error(t('adminExtra.backupInvalid'));
        return;
      }
      setRestoredCounts(null);
      setPendingPayload(parsed);
      setPendingFileName(file.name);
    } catch {
      toast.error(t('adminExtra.backupInvalid'));
    }
  };

  const clearPending = () => {
    if (importMutation.isPending) return;
    setPendingPayload(null);
    setPendingFileName(null);
    setConfirming(false);
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload) return;
    try {
      const res = await importMutation.mutateAsync(pendingPayload);
      setRestoredCounts(res.restoredCounts);
      setPendingPayload(null);
      setPendingFileName(null);
      setConfirming(false);
      toast.success(t('adminExtra.backupSuccess'));
    } catch {
      toast.error(t('adminExtra.backupInvalid'));
    }
  };

  const storeEntries = pendingPayload
    ? Object.entries(pendingPayload.stores).map(([name, rows]) => ({
        name,
        count: Array.isArray(rows) ? rows.length : 0,
      }))
    : [];

  return (
    <AdminPage
      title={t('adminExtra.backupTitle')}
      subtitle={t('adminExtra.backupDesc')}
    >
      <div className="flex items-start gap-3 rounded-card border border-status-warning/30 bg-status-warning-soft px-4 py-3">
        <AlertTriangle
          className="mt-0.5 size-4 shrink-0 text-status-warning"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-small font-semibold text-lumex-warning-text">
            {t('adminWorkspace.sensitiveOperations')}
          </p>
          <p className="text-caption text-lumex-warning-text">
            {t('adminWorkspace.backupSafety')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border-subtle">
            <CardTitle className="flex items-center gap-2">
              <Download className="size-4 text-emerald-700" aria-hidden="true" />
              {t('adminExtra.backupExportBtn')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-small text-ink-muted">
              {t('adminWorkspace.exportBackupHint')}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleExport()}
              loading={exportMutation.isPending}
            >
              {!exportMutation.isPending && (
                <Download className="size-4" aria-hidden="true" />
              )}
              <span>{t('adminExtra.backupExportBtn')}</span>
            </Button>
          </CardContent>
        </Card>

        <Card className="border-status-danger/30">
          <CardHeader className="border-b border-border-subtle">
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-4 text-status-danger" aria-hidden="true" />
              {t('adminExtra.backupRestoreBtn')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-small text-ink-muted">
              {t('adminExtra.backupConfirmDesc')}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <FileJson className="size-4" aria-hidden="true" />
              <span>{t('adminExtra.backupRestoreBtn')}</span>
            </Button>

            <PresenceFade show={Boolean(pendingPayload)} itemKey="backup-pending">
              {pendingPayload && (
                <div
                  role="region"
                  aria-label={t('adminExtra.backupRestoreBtn')}
                  className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3"
                >
                  <p className="break-all text-small font-semibold text-ink">
                    {t('adminWorkspace.selectedBackup', {
                      name: pendingFileName ?? 'JSON',
                    })}
                  </p>
                  <dl className="grid grid-cols-2 gap-2 text-caption text-ink-muted">
                    <div>
                      <dt className="text-ink-subtle">
                        {t('adminExtra.backupVersionLabel')}
                      </dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {pendingPayload.version}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-subtle">
                        {t('adminExtra.backupExportedLabel')}
                      </dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {pendingPayload.exportedAt
                          ? formatDateTime(pendingPayload.exportedAt, lang)
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                  <ul className="space-y-1 text-caption text-ink">
                    {storeEntries.map((entry) => (
                      <li
                        key={entry.name}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0 break-all font-mono text-ink-muted">
                          {entry.name}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {entry.count}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={clearPending}
                      disabled={importMutation.isPending}
                    >
                      <span>{t('admin.common.cancel')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => setConfirming(true)}
                      disabled={importMutation.isPending}
                    >
                      <Upload className="size-4" aria-hidden="true" />
                      <span>{t('adminExtra.backupRestoreBtn')}</span>
                    </Button>
                  </div>
                </div>
              )}
            </PresenceFade>

            <PresenceFade show={Boolean(restoredCounts)} itemKey="backup-restored">
              {restoredCounts && (
                <div
                  role="status"
                  className="rounded-control border border-emerald-600/30 bg-emerald-50 p-3 text-caption text-emerald-800"
                >
                  <p className="font-semibold">{t('adminExtra.backupSuccess')}</p>
                  <p className="mt-1 font-sans tabular-nums">
                    {t('adminExtra.backupCounts', {
                      products: restoredCounts.products ?? 0,
                      orders: restoredCounts.orders ?? 0,
                      users: restoredCounts.users ?? 0,
                    })}
                  </p>
                </div>
              )}
            </PresenceFade>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}
        title={t('adminExtra.backupConfirmTitle')}
        description={t('adminExtra.backupConfirmDesc')}
        variant="destructive"
        confirmLabel={t('admin.common.confirm')}
        loading={importMutation.isPending}
        onConfirm={() => void handleConfirmRestore()}
      />
    </AdminPage>
  );
}
