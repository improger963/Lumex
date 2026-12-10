import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Bell, Check, CheckCheck, ExternalLink, Mail, MessageSquare, Save } from 'lucide-react';
import { toast } from 'sonner';
import { StatusPill } from '../../../components/admin/StatusPill';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { StateFeedbackSwap } from '../../../components/common/MotionPrimitives';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Switch } from '../../../components/ui/switch';
import { NotificationIcon } from '../../../components/communication/NotificationBell';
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
import {
  LUMEX_SPRING,
  useLumexReducedMotion,
} from '../../../lib/motion';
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
  const navigate = useNavigate();
  const prefersReduced = useLumexReducedMotion();
  const [savedJustNow, setSavedJustNow] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    },
    [],
  );

  usePageSeo({
    title: t('comm.account.title'),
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
    setSavedJustNow(false);
    setGroups((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [channel]: checked,
      },
    }));
  };

  const savedPrefs = prefsQuery.data;
  const prefsChanged = savedPrefs && EVENT_GROUP_KEYS.some((key) =>
    groups[key].email !== savedPrefs[key].email || groups[key].sms !== savedPrefs[key].sms,
  );

  const handleSavePrefs = async () => {
    if (!prefsQuery.isSuccess || updatePrefs.isPending || !prefsChanged) return;
    try {
      await updatePrefs.mutateAsync(groups);
      setSavedJustNow(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedJustNow(false), 2000);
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
          className="font-heading text-section font-bold text-ink outline-none"
        >
          {t('comm.account.title')}
        </h1>
        <p className="text-small text-ink-muted">{t('comm.account.subtitle')}</p>
      </div>

      {/* Email & SMS Preferences */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border-subtle p-4 sm:p-6">
          <CardTitle>
            {t('comm.account.prefsTitle')}
          </CardTitle>
          <Button
            type="button"
            size="sm"
            data-testid="save-notification-prefs-btn"
            loading={updatePrefs.isPending}
            disabled={!prefsQuery.isSuccess || !prefsChanged}
            className="min-h-12 w-full py-3 sm:w-auto"
            onClick={() => void handleSavePrefs()}
          >
            <StateFeedbackSwap
              state={
                updatePrefs.isPending
                  ? 'pending'
                  : savedJustNow
                    ? 'success'
                    : 'idle'
              }
            >
              {savedJustNow ? (
                <Check className="size-4 text-white" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>
                {savedJustNow ? t('comm.account.prefsSaved') : t('comm.account.savePrefs')}
              </span>
            </StateFeedbackSwap>
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 p-4 sm:p-6">
          <p className="rounded-control bg-surface-muted p-3 text-caption leading-relaxed text-ink-muted">{t('customerSpace.simulatedDelivery')}</p>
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
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p id={`pref-${key}-label`} className="text-small font-semibold text-ink">{t(`comm.account.groups.${key}`)}</p>
                    <p id={`pref-${key}-hint`} className="max-w-md text-caption text-ink-muted">{t(`customerSpace.preferenceHints.${key}`)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
                    {(['email', 'sms'] as const).map((channel) => (
                      <label key={channel} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-small text-ink">
                        <Switch
                          data-testid={`pref-${key}-${channel}`}
                          className="my-0 sm:min-h-11 sm:min-w-11"
                          checked={groups[key][channel]}
                          disabled={updatePrefs.isPending}
                          aria-labelledby={`pref-${key}-label pref-${key}-${channel}-label`}
                          aria-describedby={`pref-${key}-hint`}
                          onCheckedChange={(val) => handleToggle(key, channel, val)}
                        />
                        <span id={`pref-${key}-${channel}-label`}>{t(channel === 'email' ? 'comm.account.channelEmail' : 'comm.account.channelSms')}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* In-App Notifications */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border-subtle p-4 sm:p-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Bell className="size-5 text-emerald-800" aria-hidden="true" />
            <CardTitle>
              {t('comm.account.inAppTitle')}
            </CardTitle>
            <AnimatePresence mode="popLayout" initial={false}>
              {unreadInApp > 0 && (
                <motion.span
                  key={unreadInApp}
                  initial={prefersReduced ? false : { scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.85, opacity: 0 }}
                  transition={prefersReduced ? { duration: 0 } : LUMEX_SPRING.tactile}
                >
                  <Badge>{unreadInApp}</Badge>
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          {unreadInApp > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => markAllRead.mutate(undefined, { onError: () => toast.error(t('common.errorDescription')) })}
              disabled={markAllRead.isPending}
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              <span>{t('comm.bell.markAllRead')}</span>
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          {inAppQuery.isLoading ? (
            <div role="status" aria-label={t('common.loading')} className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
          ) : inAppQuery.isError ? (
            <ErrorState onRetry={() => void inAppQuery.refetch()} />
          ) : inAppItems.length === 0 ? (
            <EmptyState compact icon={<Bell className="size-8" aria-hidden="true" strokeWidth={1.75} />}
              title={t('comm.bell.empty')}
              description={t('customerSpace.notificationsHint')}
              action={<Button variant="outline" onClick={() => navigate('/account/orders')}>{t('account.sidebar.orders')}</Button>}
            />
          ) : (
            <div className="space-y-3">
              {inAppItems.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'space-y-3 rounded-control border p-4 transition-colors duration-(--motion-standard) motion-reduce:transition-none',
                    item.read ? 'border-border-subtle bg-surface' : 'border-emerald-200 bg-emerald-50/40',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-control transition-colors duration-(--motion-standard) motion-reduce:transition-none', item.read ? 'bg-surface-muted text-ink-muted' : 'bg-emerald-100 text-emerald-800')}><NotificationIcon type={item.type} /></span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="break-words text-small font-semibold text-ink">{item.title[lang] || item.title.hy}</p>
                      <p className="whitespace-pre-wrap break-words text-small text-ink-muted">{item.body[lang] || item.body.hy}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-muted">
                        <time dateTime={item.createdAt}>{formatDateTime(item.createdAt, lang)}</time>
                        <span className={cn('transition-colors duration-(--motion-micro) motion-reduce:transition-none', !item.read && 'font-semibold text-emerald-800')}>{t(item.read ? 'comm.chat.readStatus' : 'customerSpace.unread')}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {!item.read && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={markRead.isPending}
                        onClick={() => markRead.mutate(item.id, { onError: () => toast.error(t('common.errorDescription')) })}
                      >
                        {t('customerSpace.markRead')}
                      </Button>
                    )}
                    {item.linkUrl && (
                      <Button type="button" variant="outline" size="sm"
                        onClick={() => {
                          if (!item.read) markRead.mutate(item.id, { onError: () => toast.error(t('common.errorDescription')) });
                          if (item.linkUrl === '#open-chat') window.dispatchEvent(new CustomEvent('lumex:open-chat'));
                          else navigate(item.linkUrl);
                        }}
                      >
                        <span>{t('comm.bell.openItem')}</span>
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Customer Email / SMS Message History */}
      <Card>
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('comm.account.historyTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6" data-testid="account-message-history">
          {historyQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : historyQuery.isError ? (
            <ErrorState onRetry={() => void historyQuery.refetch()} />
          ) : historyItems.length === 0 ? (
            <EmptyState compact icon={<Mail className="size-8" aria-hidden="true" strokeWidth={1.75} />}
              title={t('comm.account.historyEmpty')}
              description={t('customerSpace.simulatedDelivery')}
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
                    <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted tabular-nums">
                      <StatusPill
                        tone={
                          msg.status === 'sent'
                            ? 'success'
                            : msg.status === 'failed'
                              ? 'danger'
                              : 'warning'
                        }
                        dot
                      >
                        {t(
                          msg.status === 'sent'
                            ? 'comm.outbox.statusSent'
                            : msg.status === 'failed'
                              ? 'comm.outbox.statusFailed'
                              : 'comm.outbox.statusQueued',
                        )}
                      </StatusPill>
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
                  <p className="break-all text-caption text-ink-muted">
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
