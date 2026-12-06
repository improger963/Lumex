import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Eye, History, Save, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { SparkSpinner } from '../../common/SparkSpinner';
import { cn } from '../../../lib/utils';
import {
  usePublishContent,
  useRevertContent,
  useScheduleContent,
  useSaveContentDraft,
  useUnpublishContent,
} from '../../../hooks/useContent';
import { ApiError, type ContentDataByKind, type ContentKind, type ContentRecord } from '../../../services/types';

function toLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusTone(status: ContentRecord['status']): string {
  if (status === 'published') return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  if (status === 'scheduled') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-border-strong bg-surface-muted text-ink-muted';
}

export function ContentEditorShell({
  record,
  draft,
  dirty,
  children,
}: {
  record: ContentRecord;
  draft: ContentDataByKind[ContentKind];
  dirty: boolean;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const saveMutation = useSaveContentDraft();
  const publishMutation = usePublishContent();
  const unpublishMutation = useUnpublishContent();
  const scheduleMutation = useScheduleContent();
  const revertMutation = useRevertContent();

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishAt, setPublishAt] = useState(toLocalInput(record.publishAt));
  const [unpublishAt, setUnpublishAt] = useState(toLocalInput(record.unpublishAt));

  const busy =
    saveMutation.isPending ||
    publishMutation.isPending ||
    unpublishMutation.isPending ||
    scheduleMutation.isPending ||
    revertMutation.isPending;

  const errorMessage = (err: unknown): string => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
      return t('admin.cms.conflict');
    }
    return t('admin.cms.actionError');
  };

  const handleSave = async () => {
    try {
      await saveMutation.mutateAsync({
        key: record.key,
        payload: { data: draft, expectedVersion: record.version },
      });
      toast.success(t('admin.cms.savedToast'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handlePublish = async () => {
    try {
      if (record.status === 'published') {
        await unpublishMutation.mutateAsync({
          key: record.key,
          expectedVersion: record.version,
        });
        toast.success(t('admin.cms.unpublishedToast'));
      } else {
        await publishMutation.mutateAsync({
          key: record.key,
          expectedVersion: record.version,
        });
        toast.success(t('admin.cms.publishedToast'));
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleSchedule = async () => {
    if (!publishAt) {
      toast.error(t('admin.cms.scheduleNeedsDate'));
      return;
    }
    try {
      await scheduleMutation.mutateAsync({
        key: record.key,
        publishAt: new Date(publishAt).toISOString(),
        unpublishAt: unpublishAt ? new Date(unpublishAt).toISOString() : undefined,
        expectedVersion: record.version,
      });
      toast.success(t('admin.cms.scheduledToast'));
      setScheduleOpen(false);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleRevert = async (version: number) => {
    try {
      await revertMutation.mutateAsync({ key: record.key, version });
      toast.success(t('admin.cms.revertedToast'));
      setHistoryOpen(false);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'ru' ? 'ru-RU' : 'hy-AM', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2.5 py-1 text-micro font-semibold',
              statusTone(record.status),
            )}
          >
            {t(`admin.cms.status.${record.status}`)}
          </span>
          <Badge variant="secondary" className="font-mono text-micro">
            v{record.version}
          </Badge>
          <span className="text-caption text-ink-muted">
            {t('admin.cms.lastUpdated', {
              date: dateFmt.format(new Date(record.updatedAt)),
              by: record.updatedBy,
            })}
          </span>
          {dirty && (
            <span className="text-micro font-semibold text-status-warning">
              {t('admin.cms.unsaved')}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to="/" aria-label={t('admin.cms.viewStore')} />}
            title={t('admin.cms.viewStore')}
          >
            <Eye className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('admin.cms.viewStore')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label={t('admin.cms.schedule')}
            title={t('admin.cms.schedule')}
            onClick={() => {
              setPublishAt(toLocalInput(record.publishAt));
              setUnpublishAt(toLocalInput(record.unpublishAt));
              setScheduleOpen(true);
            }}
            disabled={busy}
          >
            <CalendarClock className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('admin.cms.schedule')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label={t('admin.cms.versions')}
            title={t('admin.cms.versions')}
            onClick={() => setHistoryOpen(true)}
            disabled={record.history.length === 0}
          >
            <History className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('admin.cms.versions')}</span>
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleSave()} disabled={busy || !dirty}>
            {saveMutation.isPending ? <SparkSpinner size={15} /> : <Save className="size-4" />}
            <span>{t('admin.cms.saveDraft')}</span>
          </Button>
          <Button type="button" size="sm" onClick={() => void handlePublish()} disabled={busy}>
            {record.status === 'published' ? <Undo2 className="size-4" /> : <Send className="size-4" />}
            <span>{record.status === 'published' ? t('admin.cms.unpublish') : t('admin.cms.publish')}</span>
          </Button>
        </div>
      </div>

      {children}

      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.schedule')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cms-publish-at">{t('admin.cms.publishAt')}</Label>
              <Input
                id="cms-publish-at"
                type="datetime-local"
                value={publishAt}
                onChange={(e) => setPublishAt(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cms-unpublish-at">{t('admin.cms.unpublishAt')}</Label>
              <Input
                id="cms-unpublish-at"
                type="datetime-local"
                value={unpublishAt}
                onChange={(e) => setUnpublishAt(e.target.value)}
              />
            </div>
            <p className="text-caption text-ink-muted">{t('admin.cms.scheduleHint')}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setScheduleOpen(false)}>
              {t('admin.common.cancel')}
            </Button>
            <Button type="button" onClick={() => void handleSchedule()} disabled={scheduleMutation.isPending}>
              {scheduleMutation.isPending && <SparkSpinner size={15} />}
              {t('admin.cms.schedule')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.versions')}</DialogTitle>
          </DialogHeader>
          {record.history.length === 0 ? (
            <p className="py-4 text-small text-ink-muted">{t('admin.cms.noVersions')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {record.history.map((entry) => (
                <li key={entry.version} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-small font-semibold text-ink">
                      v{entry.version} · {entry.diffSummary}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {dateFmt.format(new Date(entry.updatedAt))} · {entry.updatedBy}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleRevert(entry.version)}
                    disabled={revertMutation.isPending}
                  >
                    {t('admin.cms.revert')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
