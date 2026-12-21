import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Eye, History, Save, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { ConfirmDialog } from '../ConfirmDialog';
import { StickySaveBar } from '../StickySaveBar';
import { PresenceFade } from '../../common/MotionPrimitives';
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
  if (status === 'published') return 'border-lime-200 bg-lime-50 text-lime-700';
  if (status === 'scheduled') return 'border-status-warning/30 bg-status-warning-soft text-lumex-warning-text';
  return 'border-border-strong bg-surface-muted text-ink-muted';
}

export function ContentEditorShell({
  record,
  draft,
  dirty,
  children,
  stickySave = true,
}: {
  record: ContentRecord;
  draft: ContentDataByKind[ContentKind];
  dirty: boolean;
  children: ReactNode;
  stickySave?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const saveMutation = useSaveContentDraft();
  const publishMutation = usePublishContent();
  const unpublishMutation = useUnpublishContent();
  const scheduleMutation = useScheduleContent();
  const revertMutation = useRevertContent();

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [revertTarget, setRevertTarget] = useState<number | null>(null);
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
    if (err instanceof ApiError && err.code === 'CONTENT_INVALID') {
      return t('admin.cms.validationError');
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
      setRevertTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const dateFmt = new Intl.DateTimeFormat(i18n.language === 'ru' ? 'ru-RU' : 'hy-AM', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-card border border-border-subtle bg-surface p-4">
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
          <PresenceFade show={dirty} itemKey="cms-dirty">
            <span role="status" className="text-caption font-semibold text-lumex-warning-text">
              {t('admin.cms.unsaved')}
            </span>
          </PresenceFade>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to={record.kind === 'page' ? `/page/${record.key.slice(5)}` : record.kind === 'faq' ? '/faq' : record.kind === 'consent' ? '/legal/privacy' : '/'} target="_blank" rel="noopener noreferrer" aria-label={t('admin.cms.viewStore')} />}
            title={t('admin.cms.viewStore')}
          >
            <Eye className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.viewStore')}</span>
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
            disabled={busy || dirty}
          >
            <CalendarClock className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.schedule')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label={t('admin.cms.versions')}
            title={t('admin.cms.versions')}
            onClick={() => setHistoryOpen(true)}
            disabled={busy || record.history.length === 0}
          >
            <History className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.versions')}</span>
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleSave()} disabled={busy || !dirty} loading={saveMutation.isPending}>
            {!saveMutation.isPending && <Save className="size-4" aria-hidden="true" />}
            <span>{t('admin.cms.saveDraft')}</span>
          </Button>
          <Button type="button" size="sm" variant={record.status === 'published' ? 'secondary' : 'default'} onClick={() => void handlePublish()} disabled={busy || dirty} loading={publishMutation.isPending || unpublishMutation.isPending}>
            {record.status === 'published' ? <Undo2 className="size-4" /> : <Send className="size-4" />}
            <span>{record.status === 'published' ? t('admin.cms.unpublish') : t('admin.cms.publish')}</span>
          </Button>
        </div>
      </div>

      <p className="rounded-control border border-lime-200 bg-lime-50 px-4 py-3 text-small text-lime-800">
        {t('adminWorkspace.draftHint')} {dirty && t('adminWorkspace.saveBeforePublish')}
      </p>
      <fieldset disabled={busy} className="min-w-0">{children}</fieldset>
      {stickySave && <StickySaveBar dirty={dirty} saving={busy} saveLabel={t('admin.cms.saveDraft')} onSave={() => void handleSave()} />}

      <Dialog open={scheduleOpen} onOpenChange={(open) => { if (!busy) setScheduleOpen(open); }}>
        <DialogContent width="md" showCloseButton={!busy} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.schedule')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="pt-0">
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
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setScheduleOpen(false)} disabled={busy}>
              {t('admin.common.cancel')}
            </Button>
            <Button type="button" onClick={() => void handleSchedule()} loading={scheduleMutation.isPending} disabled={busy}>
              {t('admin.cms.schedule')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={(open) => { if (!busy) setHistoryOpen(open); }}>
        <DialogContent width="lg" showCloseButton={!busy} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.versions')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="pt-0">
          {record.history.length === 0 ? (
            <p className="py-4 text-small text-ink-muted">{t('admin.cms.noVersions')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {record.history.map((entry) => (
                <li key={entry.version} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-words text-small font-semibold text-ink">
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
                    onClick={() => setRevertTarget(entry.version)}
                    disabled={revertMutation.isPending}
                  >
                    {t('admin.cms.revert')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          </DialogBody>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={revertTarget !== null}
        onOpenChange={(open) => { if (!open) setRevertTarget(null); }}
        title={t('admin.cms.revert')}
        description={t('adminWorkspace.restoreVersionDescription', { version: revertTarget })}
        confirmLabel={t('admin.cms.revert')}
        loading={revertMutation.isPending}
        onConfirm={() => { if (revertTarget !== null) void handleRevert(revertTarget); }}
      />
    </div>
  );
}
