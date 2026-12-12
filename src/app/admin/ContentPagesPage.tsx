import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { Badge } from '../../components/ui/badge';
import { ContentEditorShell } from '../../components/admin/content/ContentEditorShell';
import { ContentKindForm } from '../../components/admin/content/ContentKindForm';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { ErrorState } from '../../components/common/ErrorState';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { pageKey } from '../../lib/contentRules';
import { cn } from '../../lib/utils';
import { useContentList, useContentRecord } from '../../hooks/useContent';
import type { ContentDataByKind, ContentKind } from '../../services/types';

export function ContentPagesPage() {
  const { slug } = useParams<{ slug: string }>();
  const { t } = useTranslation();

  const listQuery = useContentList('page');
  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const currentKey = slug ? pageKey(slug) : undefined;
  const recordQuery = useContentRecord(currentKey);
  const record = recordQuery.data ?? null;

  const [draft, setDraft] = useState<ContentDataByKind[ContentKind] | null>(null);

  useEffect(() => {
    if (record) setDraft(record.data);
  }, [record]);

  const dirty = Boolean(
    record && draft && JSON.stringify(draft) !== JSON.stringify(record.data),
  );

  const backLink = (
    <Link
      to="/admin/content"
      className="inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t('admin.cms.backToContent')}
    </Link>
  );

  const renderEditor = () => {
    if (!slug) {
      return (
        <div className="flex min-h-40 items-center justify-center rounded-card border border-dashed border-border-strong bg-surface p-6 text-center">
          <p className="text-small text-ink-muted">{t('admin.cms.pages.select')}</p>
        </div>
      );
    }
    if (recordQuery.isLoading) {
      return (
        <div className="flex justify-center py-12">
          <SparkSpinner size={22} />
        </div>
      );
    }
    if (recordQuery.isError) {
      return <ErrorState onRetry={() => void recordQuery.refetch()} />;
    }
    if (!record || !draft) {
      return (
        <div className="rounded-card border border-border-subtle bg-surface p-6">
          <p className="text-small text-ink-muted">{t('admin.cms.notFound')}</p>
        </div>
      );
    }
    return (
      <ContentEditorShell record={record} draft={draft} dirty={dirty}>
        <ContentKindForm
          kind={record.kind}
          value={draft}
          onChange={(next) => setDraft(next)}
        />
      </ContentEditorShell>
    );
  };

  return (
    <AdminPage
      title={t('admin.cms.kinds.pages')}
      subtitle={t('admin.cms.pages.subtitle')}
      actions={backLink}
    >
      <InlineProgressTrack
        active={
          (listQuery.isFetching && !listQuery.isLoading) ||
          (recordQuery.isFetching && !recordQuery.isLoading)
        }
      />
      <p className="text-caption text-ink-muted">{t('admin.cms.pages.seededNote')}</p>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] xl:items-start">
        <nav
          aria-label={t('admin.cms.kinds.pages')}
          className="rounded-card border border-border-subtle bg-surface p-2"
        >
          {listQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <SparkSpinner size={18} />
            </div>
          ) : listQuery.isError ? (
            <ErrorState onRetry={() => void listQuery.refetch()} />
          ) : entries.length === 0 ? (
            <p className="p-3 text-small text-ink-muted">{t('admin.cms.pages.empty')}</p>
          ) : (
            <ul className="space-y-1">
              {entries.map((entry) => {
                const entrySlug = entry.key.replace(/^page:/, '');
                const active = entrySlug === slug;
                return (
                  <li key={entry.key}>
                    <Link
                      to={`/admin/content/pages/${encodeURIComponent(entrySlug)}`}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-control px-3 py-3 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transform-none',
                        active
                          ? 'bg-emerald-50 font-semibold text-emerald-900'
                          : 'text-ink hover:bg-surface-muted',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                        <span className="break-all text-small">/{entrySlug}</span>
                      </span>
                      <Badge
                        variant={entry.status === 'published' ? 'success' : 'secondary'}
                        className="shrink-0 text-micro"
                      >
                        {t(`admin.cms.status.${entry.status}`)}
                      </Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        <div className="min-w-0">{renderEditor()}</div>
      </div>
      {dirty && (
        <p className="sr-only" role="status">
          {t('admin.cms.unsaved')}
        </p>
      )}
    </AdminPage>
  );
}
