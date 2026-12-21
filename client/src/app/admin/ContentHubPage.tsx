import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronRight, Info, Image as ImageIcon } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { Badge } from '../../components/ui/badge';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { ErrorState } from '../../components/common/ErrorState';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import {
  useContentCompleteness,
  useContentList,
  useMediaAssets,
} from '../../hooks/useContent';
import { can, type Capability } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import type { CompletenessIssue } from '../../lib/contentRules';
import type { ContentKind, ContentListEntry } from '../../services/types';

type HubEntry = {
  /** URL segment under /admin/content. */
  segment: string;
  /** i18n leaf under admin.cms.kinds. */
  titleKey: string;
  capability: Capability;
  /** Record kind backing the entry (page = a list, media = the library). */
  recordKind?: ContentKind;
  icon?: typeof ImageIcon;
};

type HubGroup = {
  id: 'identity' | 'merchandising' | 'navigation' | 'seo' | 'library';
  titleKey: string;
  entries: HubEntry[];
};

const HUB_GROUPS: HubGroup[] = [
  {
    id: 'identity', titleKey: 'admin.cms.groups.identity',
    entries: [{ segment: 'site-info', titleKey: 'siteInfo', capability: 'content.siteInfo', recordKind: 'siteInfo' }],
  },
  {
    id: 'merchandising', titleKey: 'admin.cms.groups.merchandising',
    entries: [
      { segment: 'home', titleKey: 'home', capability: 'content.homeBuilder', recordKind: 'home' },
      { segment: 'slider', titleKey: 'slider', capability: 'content.merchandising', recordKind: 'heroSlides' },
      { segment: 'daily-offer', titleKey: 'dailyOffer', capability: 'content.merchandising', recordKind: 'dailyOffer' },
      { segment: 'banners', titleKey: 'banners', capability: 'content.banners', recordKind: 'banners' },
      { segment: 'announcement', titleKey: 'announcement', capability: 'content.announcement', recordKind: 'announcement' },
      { segment: 'benefits', titleKey: 'benefits', capability: 'content.benefits', recordKind: 'benefits' },
      { segment: 'cta', titleKey: 'cta', capability: 'content.cta', recordKind: 'cta' },
    ],
  },
  {
    id: 'navigation', titleKey: 'admin.cms.groups.navigation',
    entries: [
      { segment: 'navigation', titleKey: 'navigation', capability: 'content.navigation', recordKind: 'navigation' },
      { segment: 'pages', titleKey: 'pages', capability: 'content.pages', recordKind: 'page' },
      { segment: 'faq', titleKey: 'faq', capability: 'content.faq', recordKind: 'faq' },
    ],
  },
  {
    id: 'seo', titleKey: 'admin.cms.groups.seo',
    entries: [
      { segment: 'seo', titleKey: 'seo', capability: 'content.seo', recordKind: 'seo' },
      { segment: 'legal', titleKey: 'legal', capability: 'content.legal', recordKind: 'consent' },
    ],
  },
  {
    id: 'library', titleKey: 'admin.cms.groups.library',
    entries: [{ segment: 'media', titleKey: 'media', capability: 'content.media', icon: ImageIcon }],
  },
];

function statusVariant(status: ContentListEntry['status']) {
  if (status === 'published') return 'success' as const;
  if (status === 'scheduled') return 'warning' as const;
  return 'secondary' as const;
}

function IssueRow({ issue }: { issue: CompletenessIssue }) {
  const isError = issue.severity === 'error';
  return (
    <li className="flex items-start gap-2 py-2">
      {isError ? (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-danger" aria-hidden="true" />
      ) : (
        <Info className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="break-words text-small font-medium text-ink">{issue.where}</p>
        <p className="break-words text-caption text-ink-muted">{issue.detail}</p>
      </div>
    </li>
  );
}

export function ContentHubPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const listQuery = useContentList();
  const mediaQuery = useMediaAssets();
  const completenessQuery = useContentCompleteness();

  const byKind = useMemo(() => {
    const map = new Map<ContentKind, ContentListEntry[]>();
    for (const entry of listQuery.data ?? []) {
      const bucket = map.get(entry.kind);
      if (bucket) bucket.push(entry);
      else map.set(entry.kind, [entry]);
    }
    return map;
  }, [listQuery.data]);

  const issues = completenessQuery.data ?? [];
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const visibleIssues = issues.slice(0, 6);

  const groups = HUB_GROUPS.map((group) => ({
    ...group,
    entries: group.entries.filter((entry) => can(role, entry.capability)),
  })).filter((group) => group.entries.length > 0);

  const renderMeta = (entry: HubEntry) => {
    if (entry.recordKind === 'page') {
      return (
        <span className="text-caption text-ink-muted">
          {t('admin.cms.pages.count', { count: byKind.get('page')?.length ?? 0 })}
        </span>
      );
    }
    if (!entry.recordKind) {
      return (
        <span className="text-caption text-ink-muted">
          {mediaQuery.isSuccess
            ? t('admin.cms.media.count', { count: mediaQuery.data.length })
            : t('customerSpace.dataUnavailable')}
        </span>
      );
    }
    const records = byKind.get(entry.recordKind) ?? [];
    const record = records[0];
    if (!record) return null;
    return (
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant={statusVariant(record.status)} className="text-micro">
          {t(`admin.cms.status.${record.status}`)}
        </Badge>
        <span className="font-mono text-micro text-ink-muted">v{record.version}</span>
      </span>
    );
  };

  return (
    <AdminPage
      title={t('admin.sidebar.cms')}
      subtitle={t('admin.cms.hubSubtitle')}
      actions={
        <Link
          to="/"
          className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
        >
          {t('admin.cms.viewStore')}
        </Link>
      }
    >
      <InlineProgressTrack
        active={
          (listQuery.isFetching && !listQuery.isLoading) ||
          (completenessQuery.isFetching && !completenessQuery.isLoading)
        }
      />
      <section className="rounded-card border border-border-subtle bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
            {t('admin.cms.completeness.title')}
          </h2>
          {completenessQuery.isLoading ? (
            <SparkSpinner size={16} />
          ) : completenessQuery.isError ? (
            <ErrorState onRetry={() => void completenessQuery.refetch()} />
          ) : (
            <Badge variant={errorCount > 0 ? 'destructive' : 'success'}>
              {errorCount > 0
                ? t('admin.cms.completeness.errorCount', { count: errorCount })
                : t('admin.cms.completeness.allGood')}
            </Badge>
          )}
        </div>
        {completenessQuery.isSuccess && issues.length > 0 && (
          <>
            <ul className="mt-2 divide-y divide-border-subtle">
              {visibleIssues.map((issue, index) => (
                <IssueRow key={`${issue.code}-${issue.where}-${index}`} issue={issue} />
              ))}
            </ul>
            {issues.length > visibleIssues.length && (
              <p className="pt-2 text-caption text-ink-muted">
                {t('admin.cms.completeness.more', {
                  count: issues.length - visibleIssues.length,
                })}
              </p>
            )}
          </>
        )}
      </section>

      {listQuery.isLoading ? (
        <div className="flex justify-center py-10">
          <SparkSpinner size={22} />
        </div>
      ) : listQuery.isError ? (
        <ErrorState onRetry={() => void listQuery.refetch()} />
      ) : (
        groups.map((group) => (
          <section key={group.id} className="space-y-3">
            <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
              {t(group.titleKey)}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.entries.map((entry) => {
                const Icon = entry.icon;
                return (
                  <Link
                    key={entry.segment}
                    to={`/admin/content/${entry.segment}`}
                    className="group flex min-h-11 items-center justify-between gap-3 rounded-card border border-border-subtle bg-surface p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:-translate-y-0.5 hover:border-border-strong hover:bg-surface-muted/40 hover:shadow-2 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transform-none"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {Icon && (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-muted text-ink-muted">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="break-words text-small font-semibold text-ink">
                          {t(`admin.cms.kinds.${entry.titleKey}`)}
                        </p>
                        <p className="mt-1 text-caption text-ink-muted">{t(`admin.cms.hints.${entry.titleKey}`)}</p>
                        <div className="mt-1">{renderMeta(entry)}</div>
                      </div>
                    </div>
                    <ChevronRight
                      className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </section>
        ))
      )}
    </AdminPage>
  );
}
