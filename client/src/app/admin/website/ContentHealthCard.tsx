import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronRight, Info } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { ErrorState } from '../../../components/common/ErrorState';
import { SparkSpinner } from '../../../components/common/SparkSpinner';
import { useContentCompleteness } from '../../../hooks/useContent';
import { cn } from '../../../lib/utils';
import type { CompletenessIssue } from '../../../lib/contentRules';

/**
 * Phase 05 §11 — content health inside the workspace.
 *
 * The server validates every authored record (missing translations, empty
 * required copy, broken media and link references, invalid schedules) and this
 * card surfaces exactly that list, so an operator can see which published
 * content still needs a decision instead of trusting a green "saved" toast.
 * It is workspace-level, not a tab: one aggregate read, collapsed by default
 * and opened automatically when errors exist.
 */

const VISIBLE_ISSUES = 6;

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

export function ContentHealthCard() {
  const { t } = useTranslation();
  const completenessQuery = useContentCompleteness();
  const issues = useMemo(
    () => completenessQuery.data ?? [],
    [completenessQuery.data],
  );
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const [open, setOpen] = useState(false);
  const expanded = open || errorCount > 0;
  const visibleIssues = issues.slice(0, VISIBLE_ISSUES);

  return (
    <section
      aria-label={t('admin.cms.completeness.title')}
      className="rounded-card border border-border-subtle bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
            {t('admin.cms.completeness.title')}
          </h2>
          <p className="mt-1 text-caption text-ink-muted">{t('admin.website.health.hint')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          {issues.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              aria-expanded={expanded}
              className="inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-caption font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              {t('admin.website.health.details')}
              <ChevronRight
                className={cn('size-3.5 transition-transform motion-reduce:transition-none', expanded && 'rotate-90')}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>

      {completenessQuery.isSuccess && issues.length > 0 && expanded && (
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
  );
}
