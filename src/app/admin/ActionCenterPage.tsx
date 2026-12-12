import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { useActionCenter } from '../../features/admin';
import {
  ACTION_SEVERITIES,
  groupActionItems,
  type ActionItem,
  type ActionSeverity,
} from '../../lib/actionCenter';
import { cn, formatNumber } from '../../lib/utils';

const SEVERITY_STYLES: Record<
  ActionSeverity,
  { dot: string; text: string; border: string }
> = {
  critical: {
    dot: 'bg-status-danger',
    text: 'text-lumex-error-text',
    border: 'border-status-danger/35',
  },
  warning: {
    dot: 'bg-status-warning',
    text: 'text-lumex-warning-text',
    border: 'border-status-warning/35',
  },
  info: {
    dot: 'bg-emerald-600',
    text: 'text-emerald-800',
    border: 'border-border-subtle',
  },
};

/**
 * One operational queue. The count is the number of records the destination
 * page will show with the same filter, so the row never promises work that is
 * not there.
 */
function ActionRow({ item, threshold }: { item: ActionItem; threshold: number }) {
  const { t } = useTranslation();
  const style = SEVERITY_STYLES[item.severity];
  const label = t(`adminActionCenter.items.${item.id}.label`);

  return (
    <li>
      <Link
        to={item.to}
        className={cn(
          'group flex h-full flex-col gap-2 rounded-card border bg-surface p-4 shadow-1 transition-[color,background-color,border-color,box-shadow,transform] duration-(--motion-button) hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 active:scale-[0.995] motion-reduce:transition-none motion-reduce:active:scale-100',
          style.border,
        )}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-start gap-2">
            <span
              aria-hidden="true"
              className={cn('mt-1.5 size-2 shrink-0 rounded-full', style.dot)}
            />
            <span className="text-small font-semibold text-ink">{label}</span>
          </span>
          <span className="font-heading text-h4 font-bold text-ink tabular-nums">
            {formatNumber(item.count)}
          </span>
        </span>
        <span className="text-caption text-ink-muted">
          {t(`adminActionCenter.items.${item.id}.hint`, { threshold })}
        </span>
        <span
          className={cn(
            'mt-auto inline-flex items-center gap-1 text-caption font-semibold',
            style.text,
          )}
        >
          {t(`adminActionCenter.items.${item.id}.next`)}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-(--motion-button) group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </span>
      </Link>
    </li>
  );
}

function SummaryTile({
  label,
  value,
  tone,
  isLoading,
}: {
  label: string;
  value: number;
  tone?: ActionSeverity;
  isLoading: boolean;
}) {
  return (
    <div className="rounded-card border border-border-subtle bg-surface p-4 shadow-1">
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="mt-1 flex items-center gap-2 font-heading text-h3 font-bold text-ink tabular-nums">
        {tone && (
          <span
            aria-hidden="true"
            className={cn('size-2.5 rounded-full', SEVERITY_STYLES[tone].dot)}
          />
        )}
        {isLoading ? '—' : formatNumber(value)}
      </p>
    </div>
  );
}

export function ActionCenterPage() {
  const { t } = useTranslation();
  const {
    items,
    summary,
    isLoading,
    isRefreshing,
    partialFailure,
    retry,
    lowStockThreshold,
  } = useActionCenter();
  const groups = groupActionItems(items);
  const hasItems = items.length > 0;

  return (
    <AdminPage
      title={t('adminActionCenter.title')}
      subtitle={t('adminActionCenter.subtitle')}
      actions={
        <Button variant="secondary" onClick={retry}>
          <RefreshCw className="size-4" aria-hidden="true" />
          <span>{t('adminActionCenter.refresh')}</span>
        </Button>
      }
    >
      <InlineProgressTrack active={isRefreshing} label={t('common.loading')} />

      {partialFailure && (
        <div
          role="alert"
          data-testid="admin-action-center-unavailable"
          className="flex flex-col gap-3 rounded-card border border-status-warning/40 bg-status-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-lumex-warning-text"
            />
            <div className="space-y-1">
              <p className="text-small font-semibold text-ink">
                {t('adminActionCenter.unavailableTitle')}
              </p>
              <p className="text-caption text-ink-secondary">
                {t('adminActionCenter.unavailableBody')}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={retry} className="shrink-0">
            {t('adminActionCenter.retry')}
          </Button>
        </div>
      )}

      <section
        aria-label={t('adminActionCenter.summaryOpen')}
        data-testid="admin-action-center-summary"
        className="grid gap-3 sm:grid-cols-3"
      >
        <SummaryTile
          label={t('adminActionCenter.summaryOpen')}
          value={summary.total}
          isLoading={isLoading}
        />
        <SummaryTile
          label={t('adminActionCenter.summaryAreas')}
          value={summary.areas}
          isLoading={isLoading}
        />
        <SummaryTile
          label={t('adminActionCenter.summaryCritical')}
          value={summary.critical}
          tone="critical"
          isLoading={isLoading}
        />
      </section>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-36 rounded-card" />
          ))}
        </div>
      ) : hasItems ? (
        <div className="space-y-6">
          {ACTION_SEVERITIES.map((severity) => {
            const groupItems = groups[severity];
            if (groupItems.length === 0) return null;
            const style = SEVERITY_STYLES[severity];
            return (
              <section
                key={severity}
                aria-labelledby={`action-center-${severity}`}
                className="space-y-3"
              >
                <h2
                  id={`action-center-${severity}`}
                  className="flex items-center gap-2 font-heading text-h4 font-bold text-ink"
                >
                  <span
                    aria-hidden="true"
                    className={cn('size-2.5 rounded-full', style.dot)}
                  />
                  {t(`adminActionCenter.severity.${severity}`)}
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {groupItems.map((item) => (
                    <ActionRow
                      key={item.id}
                      item={item}
                      threshold={lowStockThreshold}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <Card data-testid="admin-action-center-empty">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-card bg-surface-sage text-emerald-700">
              <CheckCircle2 className="size-6" aria-hidden="true" />
            </span>
            <p className="text-h4 font-heading font-bold text-ink">
              {t('adminActionCenter.emptyTitle')}
            </p>
            <p className="max-w-prose text-small text-ink-muted">
              {t('adminActionCenter.emptyBody')}
            </p>
          </CardContent>
        </Card>
      )}

      <p className="text-caption text-ink-muted">
        {t('adminActionCenter.thresholdNote', { threshold: lowStockThreshold })}
      </p>
    </AdminPage>
  );
}
