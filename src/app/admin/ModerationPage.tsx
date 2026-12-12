import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Check,
  Download,
  EyeOff,
  Mail,
  MessageSquare,
  PhoneCall,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { getReviewStatusTone, StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { InlineProgressTrack, SelectionIndicator } from '../../components/common/MotionPrimitives';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import {
  useAdminBackInStock,
  useAdminCallbacks,
  useAdminHandleCallback,
  useAdminMarkBackInStockNotified,
  useAdminModerateReview,
  useAdminNewsletterSubscribers,
  useAdminProducts,
  useAdminReviews,
} from '../../features/admin';
import { cn, formatDateTime, formatPhone, getLocalized } from '../../lib/utils';
import type { AdminProduct, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type TabKey = 'reviews' | 'callbacks' | 'backInStock' | 'newsletter';

export function ModerationPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab: TabKey = requestedTab === 'callbacks' || requestedTab === 'backInStock' || requestedTab === 'newsletter' ? requestedTab : 'reviews';
  const pendingOnly = searchParams.get('pending') === '1';
  const setTab = (value: TabKey) => setSearchParams((previous) => {
    const next = new URLSearchParams(previous);
    next.set('tab', value);
    return next;
  });

  const reviewsQuery = useAdminReviews();
  const callbacksQuery = useAdminCallbacks();
  const backInStockQuery = useAdminBackInStock();
  const newsletterQuery = useAdminNewsletterSubscribers();
  const productsQuery = useAdminProducts({ page: 1, pageSize: 1000 });

  const moderateReviewMutation = useAdminModerateReview();
  const handleCallbackMutation = useAdminHandleCallback();
  const markNotifiedMutation = useAdminMarkBackInStockNotified();
  const visibleReviews = (reviewsQuery.data ?? []).filter((row) => !pendingOnly || row.status === 'pending');
  const visibleCallbacks = (callbacksQuery.data ?? []).filter((row) => !pendingOnly || row.status === 'pending');

  const productMap = useMemo(() => {
    const map = new Map<string, AdminProduct>();
    for (const p of productsQuery.data?.items ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [productsQuery.data]);

  const handleExportNewsletter = () => {
    const rows = newsletterQuery.data ?? [];
    const lines = [
      ['Email', 'Locale', 'SubscribedAt'].join(','),
      ...rows.map((r) => [r.email, r.locale, r.subscribedAt].join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumex-newsletter-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (
    reviewsQuery.isError ||
    callbacksQuery.isError ||
    backInStockQuery.isError ||
    newsletterQuery.isError
  ) {
    return (
      <ErrorState
        onRetry={() => {
          void reviewsQuery.refetch();
          void callbacksQuery.refetch();
          void backInStockQuery.refetch();
          void newsletterQuery.refetch();
        }}
      />
    );
  }

  const pendingReviews = (reviewsQuery.data ?? []).filter(
    (r) => r.status === 'pending',
  ).length;
  const pendingCallbacks = (callbacksQuery.data ?? []).filter(
    (c) => c.status === 'pending',
  ).length;

  const tabs: {
    key: TabKey;
    label: string;
    icon: typeof MessageSquare;
    badge?: number;
  }[] = [
    {
      key: 'reviews',
      label: t('adminExtra.tabReviews'),
      icon: MessageSquare,
      badge: pendingReviews,
    },
    {
      key: 'callbacks',
      label: t('adminExtra.tabCallbacks'),
      icon: PhoneCall,
      badge: pendingCallbacks,
    },
    {
      key: 'backInStock',
      label: t('adminExtra.tabBackInStock'),
      icon: Bell,
    },
    {
      key: 'newsletter',
      label: t('adminExtra.tabNewsletter'),
      icon: Mail,
    },
  ];

  const anyFetching =
    reviewsQuery.isFetching ||
    callbacksQuery.isFetching ||
    backInStockQuery.isFetching ||
    newsletterQuery.isFetching;

  return (
    <AdminPage title={t('adminExtra.moderationTitle')}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-border-subtle bg-surface p-2" role="group" aria-label={t('adminExtra.moderationTitle')}>
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                aria-pressed={active}
                className={cn(
                  'relative flex min-h-11 max-w-full items-center gap-2 rounded-control border px-3 py-2 text-small font-medium transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none',
                  active
                    ? 'border-emerald-200 text-emerald-900'
                    : 'border-transparent text-ink-muted hover:text-ink',
                )}
              >
                {active && (
                  <SelectionIndicator
                    layoutId="moderation-tab-pill"
                    className="absolute inset-0 rounded-control bg-emerald-50"
                  />
                )}
                <Icon className="relative z-10 size-4" aria-hidden="true" />
                <span className="relative z-10">{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <Badge variant="default" className="relative z-10 font-sans text-micro tabular-nums">
                    {item.badge}
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
        <InlineProgressTrack active={anyFetching} />

        {(tab === 'reviews' || tab === 'callbacks') && <label className="flex min-h-11 items-center gap-2 text-small">
          <input type="checkbox" checked={pendingOnly} onChange={(event) => setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            if (event.target.checked) next.set('pending', '1'); else next.delete('pending');
            return next;
          })} />
          {t('adminV7.pendingOnly')}
        </label>}
        {tab === 'reviews' && (
          <div className="space-y-3">
            {reviewsQuery.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : visibleReviews.length === 0 ? (
              <EmptyStateAdmin title={t('adminExtra.moderationEmpty')} />
            ) : (
              visibleReviews.map((rev) => {
                const prod = productMap.get(rev.productId);
                return (
                  <Card
                    key={rev.id}
                    className="rounded-card border-border-subtle bg-surface shadow-1"
                  >
                    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-2 break-words">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">
                            {rev.userName}
                          </span>
                          <span className="inline-flex items-center gap-1 text-caption text-lumex-warning-text" role="img" aria-label={t('adminWorkspace.rating', { count: rev.rating })}>
                            {Array.from({ length: rev.rating }).map((_, idx) => (
                              <Star
                                key={idx}
                                className="size-3.5 fill-current"
                                aria-hidden="true"
                              />
                            ))}
                          </span>
                          <StatusPill tone={getReviewStatusTone(rev.status)} dot>
                            {t(`adminWorkspace.reviewStatus.${rev.status}`)}
                          </StatusPill>
                          {rev.verifiedPurchase && (
                            <Badge variant="outline">
                              {t('productExtra.verifiedBuyer')}
                            </Badge>
                          )}
                        </div>
                      {prod && (
                        <p className="text-caption font-medium text-emerald-800">
                          {getLocalized(prod.name, lang)} ({prod.sku})
                        </p>
                      )}
                      {rev.title && (
                        <p className="font-medium text-ink">{rev.title}</p>
                      )}
                      <p className="whitespace-pre-wrap break-words text-small text-ink-muted">{rev.comment}</p>
                      <p className="font-mono text-caption text-ink-muted">
                        {formatDateTime(rev.createdAt, lang)}
                      </p>
                    </div>

                    <div className="flex max-w-full flex-wrap items-center gap-2">
                      {rev.status !== 'approved' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={async () => {
                            try {
                              await moderateReviewMutation.mutateAsync({ id: rev.id, status: 'approved' });
                              toast.success(t('adminExtra.reviewApprovedToast'));
                            } catch {
                              toast.error(t('common.errorDescription'));
                            }
                          }}
                          disabled={moderateReviewMutation.isPending}
                        >
                          <Check className="size-3.5" />
                          <span>{t('adminExtra.approveReview')}</span>
                        </Button>
                      )}
                      {rev.status !== 'hidden' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            try {
                              await moderateReviewMutation.mutateAsync({ id: rev.id, status: 'hidden' });
                              toast.success(t('adminExtra.reviewHiddenToast'));
                            } catch {
                              toast.error(t('common.errorDescription'));
                            }
                          }}
                          disabled={moderateReviewMutation.isPending}
                        >
                          <EyeOff className="size-3.5" />
                          <span>{t('adminExtra.hideReview')}</span>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === 'callbacks' && (
        <div className="space-y-3">
          {callbacksQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : visibleCallbacks.length === 0 ? (
            <EmptyStateAdmin title={t('adminExtra.moderationEmpty')} />
          ) : (
            visibleCallbacks.map((cb) => (
              <Card
                key={cb.id}
                className="rounded-card border-border-subtle bg-surface shadow-1"
              >
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1 break-words">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{cb.name}</span>
                      <a
                        href={`tel:${cb.phone}`}
                        className="inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center font-mono text-small text-emerald-800 hover:underline"
                      >
                        {formatPhone(cb.phone)}
                      </a>
                      <StatusPill tone={cb.status === 'handled' ? 'success' : 'warning'} dot>
                        {t(`adminWorkspace.callbackStatus.${cb.status}`)}
                      </StatusPill>
                    </div>
                    {cb.topic && (
                      <p className="text-caption font-medium text-ink">
                        {cb.topic}
                      </p>
                    )}
                    {cb.message && (
                      <p className="text-small text-ink-muted">{cb.message}</p>
                    )}
                    <p className="font-mono text-caption text-ink-muted">
                      {formatDateTime(cb.createdAt, lang)}
                      {cb.handledBy ? ` · ${cb.handledBy}` : ''}
                    </p>
                  </div>

                  {cb.status === 'pending' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        try {
                          await handleCallbackMutation.mutateAsync(cb.id);
                          toast.success(t('adminExtra.callbackHandledToast'));
                        } catch {
                          toast.error(t('common.errorDescription'));
                        }
                      }}
                      disabled={handleCallbackMutation.isPending}
                    >
                      <Check className="size-4" />
                      <span>{t('adminExtra.markHandled')}</span>
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {tab === 'backInStock' && (
        <div className="space-y-3">
          {backInStockQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (backInStockQuery.data ?? []).length === 0 ? (
            <EmptyStateAdmin title={t('adminExtra.moderationEmpty')} />
          ) : (
            (backInStockQuery.data ?? []).map((sub) => (
              <Card
                key={sub.id}
                className="rounded-card border-border-subtle bg-surface shadow-1"
              >
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1 break-words">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">
                        {getLocalized(sub.productName, lang)}
                      </span>
                      <span className="font-mono text-caption text-ink-muted">
                        {sub.sku}
                      </span>
                      <StatusPill tone={sub.notified ? 'success' : 'warning'} dot>
                        {sub.notified
                          ? t('adminExtra.backInStockNotified')
                          : t('adminExtra.backInStockPending')}
                      </StatusPill>
                    </div>
                    <p className="text-small text-ink-muted">
                      {sub.email}
                      {sub.phone ? ` · ${formatPhone(sub.phone)}` : ''}
                    </p>
                    <p className="font-mono text-caption text-ink-muted">
                      {formatDateTime(sub.createdAt, lang)}
                    </p>
                  </div>

                  {!sub.notified && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await markNotifiedMutation.mutateAsync(sub.id);
                          toast.success(t('adminExtra.backInStockNotifiedToast'));
                        } catch {
                          toast.error(t('common.errorDescription'));
                        }
                      }}
                      disabled={markNotifiedMutation.isPending}
                    >
                      <Check className="size-3.5" />
                      <span>{t('adminExtra.markNotified')}</span>
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {tab === 'newsletter' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-small font-medium text-ink-muted">
              {t('adminExtra.newsletterCount', {
                count: newsletterQuery.data?.length ?? 0,
              })}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleExportNewsletter}
              disabled={(newsletterQuery.data?.length ?? 0) === 0}
            >
              <Download className="size-4" />
              <span>{t('adminExtra.newsletterExportCsv')}</span>
            </Button>
          </div>

          {newsletterQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (newsletterQuery.data ?? []).length === 0 ? (
            <EmptyStateAdmin title={t('adminExtra.moderationEmpty')} />
          ) : (
            <div className="divide-y divide-border-subtle rounded-card border border-border-subtle bg-surface shadow-1">
              {(newsletterQuery.data ?? []).map((entry) => (
                <div
                  key={entry.email}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-small"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 break-all font-medium text-ink">{entry.email}</span>
                    <Badge variant="outline" className="uppercase">
                      {entry.locale}
                    </Badge>
                  </div>
                  <span className="font-mono text-caption text-ink-muted">
                    {formatDateTime(entry.subscribedAt, lang)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
    </AdminPage>
  );
}
