import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { SparkSpinner } from '../../components/common/SparkSpinner';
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
import type { DatabaseBackupPayload } from '../../services/types';

export function BackupPage() {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMutation = useAdminExportDatabase();
  const importMutation = useAdminImportDatabase();

  const [pendingPayload, setPendingPayload] =
    useState<DatabaseBackupPayload | null>(null);
  const [restoredCounts, setRestoredCounts] = useState<Record<
    string,
    number
  > | null>(null);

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
      setPendingPayload(parsed);
    } catch {
      toast.error(t('adminExtra.backupInvalid'));
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload) return;
    try {
      const res = await importMutation.mutateAsync(pendingPayload);
      setRestoredCounts(res.restoredCounts);
      setPendingPayload(null);
      toast.success(t('adminExtra.backupSuccess'));
    } catch {
      toast.error(t('adminExtra.backupInvalid'));
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t('adminExtra.backupTitle')}
        subtitle={t('adminExtra.backupDesc')}
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader className="border-b border-border-subtle pb-4">
            <CardTitle className="font-heading text-lg font-bold tracking-tight text-ink">
              {t('adminExtra.backupExportBtn')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <p className="text-small text-ink-muted">
              {t('adminExtra.backupDesc')}
            </p>
            <Button
              type="button"
              onClick={() => void handleExport()}
              disabled={exportMutation.isPending}
            >
              {exportMutation.isPending ? (
                <SparkSpinner size={16} />
              ) : (
                <Download className="size-4" />
              )}
              <span>{t('adminExtra.backupExportBtn')}</span>
            </Button>
          </CardContent>
        </Card>

        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader className="border-b border-border-subtle pb-4">
            <CardTitle className="font-heading text-lg font-bold tracking-tight text-ink">
              {t('adminExtra.backupRestoreBtn')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <p className="text-small text-ink-muted">
              {t('adminExtra.backupConfirmDesc')}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                void handleFileChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={importMutation.isPending}
            >
              <Upload className="size-4" />
              <span>{t('adminExtra.backupRestoreBtn')}</span>
            </Button>

            {restoredCounts && (
              <div className="rounded-control border border-emerald-600/30 bg-emerald-50 p-3 text-caption text-emerald-700">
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
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(pendingPayload)}
        onOpenChange={(open) => {
          if (!open) setPendingPayload(null);
        }}
        title={t('adminExtra.backupConfirmTitle')}
        description={t('adminExtra.backupConfirmDesc')}
        variant="destructive"
        confirmLabel={t('admin.common.confirm')}
        loading={importMutation.isPending}
        onConfirm={() => void handleConfirmRestore()}
      />
    </div>
  );
}
