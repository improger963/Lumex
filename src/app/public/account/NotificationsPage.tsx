import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, CheckCheck, ExternalLink, Mail, MessageSquare, Save } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Checkbox } from '../../../components/ui/checkbox';
import { Skeleton } from '../../../components/ui/skeleton';
import {
  useInAppNotifications,
  useMarkAllInAppNotificationsRead,
  useMarkInAppNotificationRead,
  useMyMessageHistory,
  useMyNotificationPreferences,
  useUpdateMyNotificationPreferences,
} from '../../../hooks/useCommunication';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { usePageSeo } from '../../../lib/seo';
import { cn, formatDateTime } from '../../../lib/utils';
import type {
  Locale,
  NotificationEventGroup,
  UpdateNotificationPreferencesPayload,
} from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

const DEFAULT_GROUPS: UpdateNotificationPreferencesPayload = {
  orders: { email: true, sms: true },
  payments: { email: true, sms: true },
  backInStock: { email: true, sms: false },
  callbacks: { email: true, sms: true },
  security: { email: true, sms: false },
};

const EVENT_GROUP_KEYS: NotificationEventGroup[] = [
  'orders',
  'payments',
  'backInStock',
  'callbacks',
  'security',
];

export function NotificationsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();

  usePageSeo({
    title: `${t('comm.account.title')} — LUMEX`,
    description: t('comm.account.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const prefsQuery = useMyNotificationPreferences();
  const updatePrefs = useUpdateMyNotificationPreferences();
  const historyQuery = useMyMessageHistory();
  const inAppQuery = useInAppNotifications();
  const markRead = useMarkInAppNotificationRead();
  const markAllRead = useMarkAllInAppNotificationsRead();

  const [groups, setGroups] =
    useState<UpdateNotificationPreferencesPayload>(DEFAULT_GROUPS);

  useEffect(() => {
    if (prefsQuery.data) {
      setGroups({
        orders: prefsQuery.data.orders,
        payments: prefsQuery.data.payments,
        backInStock: prefsQuery.data.backInStock,
        callbacks: prefsQuery.data.callbacks,
        security: prefsQuery.data.security,
      });
    }
  }, [prefsQuery.data]);

  const handleToggle = (
    group: NotificationEventGroup,
    channel: 'email' | 'sms',
    checked: boolean,
  ) => {
    setGroups((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [channel]: checked,
      },
    }));
  };

  const handleSavePrefs = async () => {
    try {
      await updatePrefs.mutateAsync(groups);
      toast.success(t('comm.account.prefsSaved'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const inAppItems = inAppQuery.data ?? [];
  const unreadInApp = inAppItems.filter((n) => !n.read).length;
  const historyItems = historyQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-h2 font-bold text-ink outline-none"
        >
          {t('comm.account.title')}
        </h1>
        <p className="text-small text-ink-muted">{t('comm.account.subtitle')}</p>
      </div>

      {/* Email & SMS Preferences */}
      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <CardTitle className="font-heading text-lg font-bold text-ink">
            {t('comm.account.prefsTitle')}
          </CardTitle>
          <Button
            type="button"
            size="sm"
            data-testid="save-notification-prefs-btn"
            loading={updatePrefs.isPending}
            onClick={() => void handleSavePrefs()}
          >
            <Save className="size-4" aria-hidden="true" />
            <span>{t('comm.account.savePrefs')}</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-5">
          {prefsQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : prefsQuery.isError ? (
            <ErrorState onRetry={() => void prefsQuery.refetch()} />
          ) : (
            <div className="divide-y divide-border-subtle">
              {EVENT_GROUP_KEYS.map((key) => (
                <div
                  key={key}
                  className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="text-small font-medium text-ink">
                    {t(`comm.account.groups.${key}`)}
                  </span>
                  <div className="flex items-center gap-6">
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-small text-ink sm:min-h-0">
                      <Checkbox
                        data-testid={`pref-${key}-email`}
                        checked={groups[key].email}
                        onCheckedChange={(val) =>
                          handleToggle(key, 'email', Boolean(val))
                        }
                      />
                      <span>{t('comm.account.channelEmail')}</span>
                    </label>
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-small text-ink sm:min-h-0">
                      <Checkbox
                        data-testid={`pref-${key}-sms`}
                        checked={groups[key].sms}
                        onCheckedChange={(val) =>
                          handleToggle(key, 'sms', Boolean(val))
                        }
                      />
                      <span>{t('comm.account.channelSms')}</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* In-App Notifications */}
      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div className="flex items-center gap-2">
            <Bell className="size-4 text-emerald-700" aria-hidden="true" />
            <CardTitle className="font-heading text-lg font-bold text-ink">
              {t('comm.account.inAppTitle')}
            </CardTitle>
            {unreadInApp > 0 && <Badge>{unreadInApp}</Badge>}
          </div>
          {unreadInApp > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => markAllRead.mutate()}
              disabled={markAllRead.isPending}
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              <span>{t('comm.bell.markAllRead')}</span>
            </Button>
          )}
        </CardHeader>
        <CardContent className="pt-5">
          {inAppItems.length === 0 ? (
            <EmptyState
              title={t('comm.bell.empty')}
              description={t('comm.account.subtitle')}
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {inAppItems.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between',
                    !item.read && 'rounded-control bg-emerald-50/40 px-3',
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-small font-semibold text-ink">
                      {item.title[lang] || item.title.hy}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {item.body[lang] || item.body.hy}
                    </p>
                    <p className="text-[11px] text-ink-subtle tabular-nums">
                      {formatDateTime(item.createdAt, lang)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!item.read && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => markRead.mutate(item.id)}
                      >
                        {t('comm.bell.markAllRead')}
                      </Button>
                    )}
                    {item.linkUrl && item.linkUrl !== '#open-chat' && (
                      <Link
                        to={item.linkUrl}
                        onClick={() => {
                          if (!item.read) markRead.mutate(item.id);
                        }}
                        className="inline-flex min-h-9 items-center gap-1 rounded-control border border-border-subtle bg-surface px-3 text-caption font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        <span>{t('comm.bell.openItem')}</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Customer Email / SMS Message History */}
      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle className="font-heading text-lg font-bold text-ink">
            {t('comm.account.historyTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-5" data-testid="account-message-history">
          {historyQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : historyQuery.isError ? (
            <ErrorState onRetry={() => void historyQuery.refetch()} />
          ) : historyItems.length === 0 ? (
            <EmptyState
              title={t('comm.account.historyEmpty')}
              description={t('comm.account.subtitle')}
            />
          ) : (
            <div className="space-y-3">
              {historyItems.map((msg) => (
                <article
                  key={msg.id}
                  className="space-y-2 rounded-card border border-border-subtle bg-surface-muted/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="gap-1 uppercase">
                        {msg.channel === 'email' ? (
                          <Mail className="size-3" aria-hidden="true" />
                        ) : (
                          <MessageSquare className="size-3" aria-hidden="true" />
                        )}
                        <span>{msg.channel}</span>
                      </Badge>
                      <span className="text-caption font-semibold text-ink">
                        {t(`comm.outbox.templates.${msg.templateKey}`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-caption text-ink-muted tabular-nums">
                      <Badge
                        variant={
                          msg.status === 'sent'
                            ? 'default'
                            : msg.status === 'failed'
                              ? 'destructive'
                              : 'secondary'
                        }
                      >
                        {t(
                          msg.status === 'sent'
                            ? 'comm.outbox.statusSent'
                            : msg.status === 'failed'
                              ? 'comm.outbox.statusFailed'
                              : 'comm.outbox.statusQueued',
                        )}
                      </Badge>
                      <span>{formatDateTime(msg.createdAt, lang)}</span>
                    </div>
                  </div>
                  {msg.subject && (
                    <p className="text-small font-semibold text-ink">
                      {msg.subject}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words text-caption leading-relaxed text-ink-muted">
                    {msg.body}
                  </p>
                  <p className="font-mono text-[11px] text-ink-subtle">
                    {msg.recipient}
                  </p>
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
