import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SparkSpinner } from '../../common/SparkSpinner';
import { ErrorState } from '../../common/ErrorState';
import { InlineProgressTrack } from '../../common/MotionPrimitives';
import { useContentRecord } from '../../../hooks/useContent';
import { ContentEditorShell } from './ContentEditorShell';
import { ContentKindForm } from './ContentKindForm';
import type { ContentDataByKind, ContentKind } from '../../../services/types';

/**
 * One CMS record, one editor.
 *
 * Phase 05 §1 — this is the single reusable editor body that the Website
 * Management workspace mounts per active tab. It owns the record fetch, the
 * local draft, the dirty flag and the leave-guard, and renders the shared
 * publish/schedule/version shell. Nothing else in the admin duplicates it.
 */
export function ContentRecordEditor({
  kind,
  recordKey,
  title,
  titleKey,
  hintKey,
  onDirtyChange,
}: {
  kind: ContentKind;
  recordKey: string;
  /** Heading above the shell; defaults to the kind's own dictionary title. */
  title?: string;
  /** Leaf under `admin.cms.kinds` used when no explicit title is given. */
  titleKey?: string;
  /** Leaf under `admin.cms.hints` with the one-line placement guidance. */
  hintKey?: string;
  /** Lets the workspace warn before a tab switch discards an unsaved draft. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const recordQuery = useContentRecord(recordKey);
  const record = recordQuery.data ?? null;
  const [draft, setDraft] = useState<ContentDataByKind[ContentKind] | null>(null);

  // Seed the local draft from the server record; re-seed on every committed
  // version so a save/revert replaces the in-progress edits.
  useEffect(() => {
    if (record) setDraft(record.data);
  }, [record]);

  const dirty = Boolean(record && draft && JSON.stringify(draft) !== JSON.stringify(record.data));

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const heading = title ?? t(`admin.cms.kinds.${titleKey ?? kind}`);

  return (
    <section className="min-w-0 space-y-3" aria-label={heading}>
      <div className="min-w-0 space-y-1">
        <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">{heading}</h2>
        {hintKey && (
          <p className="text-caption text-ink-muted">{t(`admin.cms.hints.${hintKey}`)}</p>
        )}
      </div>
      <InlineProgressTrack active={recordQuery.isFetching && !recordQuery.isLoading} />
      {recordQuery.isLoading ? (
        <div className="flex justify-center py-12">
          <SparkSpinner size={22} />
        </div>
      ) : recordQuery.isError ? (
        <ErrorState onRetry={() => void recordQuery.refetch()} />
      ) : !record || !draft ? (
        <p className="rounded-card border border-border-subtle bg-surface p-6 text-small text-ink-muted">
          {t('admin.cms.notFound')}
        </p>
      ) : (
        <ContentEditorShell record={record} draft={draft} dirty={dirty}>
          <ContentKindForm kind={record.kind} value={draft} onChange={(next) => setDraft(next)} />
        </ContentEditorShell>
      )}
    </section>
  );
}
