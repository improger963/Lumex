import { Bell, CheckCheck, CreditCard, ExternalLink, MessageSquare, Package, PackageCheck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import {
  useInAppNotifications,
  useMarkAllInAppNotificationsRead,
  useMarkInAppNotificationRead,
} from '../../hooks/useCommunication';
import {
  LUMEX_SPRING,
  getReducedTransition,
  useLumexReducedMotion,
} from '../../lib/motion';
import { cn, formatDateTime } from '../../lib/utils';
import type { InAppNotification, Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { InlineProgressTrack } from '../common/MotionPrimitives';
import { Skeleton } from '../ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function NotificationIcon({ type }: { type: InAppNotification['type'] }) {
  const Icon = {
    back_in_stock: PackageCheck,
    order_status: Package,
    payment_status: CreditCard,
    chat_reply: MessageSquare,
  }[type];
  return <Icon className="size-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />;
}

export function NotificationBell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const prefersReduced = useLumexReducedMotion();

  const notificationsQuery = useInAppNotifications();
  const notifications = notificationsQuery.data ?? [];
  const markRead = useMarkInAppNotificationRead();
  const markAllRead = useMarkAllInAppNotificationsRead();

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const totalUnread = unreadNotifs;

  const handleNotificationClick = (item: InAppNotification) => {
    if (!item.read) {
      markRead.mutate(item.id, { onError: () => toast.error(t('common.errorDescription')) });
    }
    if (item.linkUrl === '#open-chat') {
      window.requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('lumex:open-chat')));
      return;
    }
    if (item.linkUrl) {
      navigate(item.linkUrl);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            data-testid="notification-bell-trigger"
            aria-label={totalUnread > 0 ? t('customerSpace.unreadCount', { count: totalUnread }) : t('comm.bell.ariaLabel')}
            className="relative inline-flex size-11 items-center justify-center rounded-full text-ink-muted transition-[background-color,color,transform] duration-(--motion-button) hover:bg-surface-muted hover:text-ink active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transform-none"
          />
        }
      >
        <Bell className="size-5" aria-hidden="true" />
        <AnimatePresence initial={false}>
          {totalUnread > 0 && (
            <motion.span
              key="badge"
              data-testid="notification-bell-badge"
              initial={prefersReduced ? false : { opacity: 0, scale: 0.72 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0, scale: 0.72 }}
              transition={getReducedTransition(prefersReduced, LUMEX_SPRING.tactile)}
              className="absolute top-1 right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-brand-800 px-1 font-sans text-micro font-bold text-white tabular-nums"
            >
              {totalUnread > 99 ? '99+' : totalUnread}
            </motion.span>
          )}
        </AnimatePresence>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="flex w-[min(calc(100vw-24px),380px)] flex-col overflow-hidden p-0 duration-(--motion-button)"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border-default bg-surface-soft px-4 py-4">
          <p className="font-heading text-small font-bold text-ink">
            {t('comm.bell.title')}
          </p>
          {unreadNotifs > 0 && (
            <DropdownMenuItem
              closeOnClick={false}
              data-testid="notification-mark-all-read"
              onClick={() => markAllRead.mutate(undefined, { onError: () => toast.error(t('common.errorDescription')) })}
              disabled={markAllRead.isPending}
              className="min-h-11 gap-2 px-2 text-caption font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              <span>{t('comm.bell.markAllRead')}</span>
            </DropdownMenuItem>
          )}
        </div>

        <InlineProgressTrack
          active={notificationsQuery.isFetching && !notificationsQuery.isLoading}
        />

        <div className="min-h-0 max-h-[min(400px,60dvh)] divide-y divide-border-subtle overflow-y-auto overscroll-contain">
          {notificationsQuery.isLoading ? (
            <div role="status" aria-label={t('common.loading')} className="space-y-3 p-4">
              <Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" />
            </div>
          ) : notificationsQuery.isError ? (
            <div className="space-y-2 p-4 text-small text-ink-muted">
              <p role="alert">{t('common.errorDescription')}</p>
              <DropdownMenuItem closeOnClick={false} onClick={() => void notificationsQuery.refetch()} className="min-h-11 justify-center font-semibold text-emerald-800">
                {t('common.retry')}
              </DropdownMenuItem>
            </div>
          ) : notifications.length === 0 ? (
            <div className="space-y-3 px-5 py-8 text-center">
              <span className="mx-auto flex size-12 items-center justify-center text-brand-800"><Bell className="size-6" aria-hidden="true" strokeWidth={1.75} /></span>
              <p className="text-small font-semibold text-ink">{t('comm.bell.empty')}</p>
              <p className="text-caption text-ink-muted">{t('customerSpace.notificationsHint')}</p>
            </div>
          ) : (
            notifications.slice(0, 15).map((item) => (
              <DropdownMenuItem
                key={item.id}
                data-testid={`notification-item-${item.id}`}
                onClick={() => handleNotificationClick(item)}
                className={cn(
                  'flex min-h-11 w-full items-start gap-3 rounded-none px-4 py-4 text-left transition-colors duration-(--motion-button) hover:bg-surface-muted data-highlighted:bg-emerald-50',
                  !item.read && 'border-l-2 border-brand-800 bg-surface-sage'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-10 shrink-0 items-center justify-center rounded-control',
                    item.read ? 'text-ink-muted' : 'text-brand-800'
                  )}
                >
                  <NotificationIcon type={item.type} />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="break-words text-small font-semibold text-ink">
                    {!item.read && <span className="sr-only">{t('customerSpace.unread')}: </span>}
                    {item.title[lang] || item.title.hy}
                  </p>
                  <p className="line-clamp-2 break-words text-caption text-ink-muted">
                    {item.body[lang] || item.body.hy}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted tabular-nums">
                    <time dateTime={item.createdAt}>{formatDateTime(item.createdAt, lang)}</time>
                    {item.linkUrl && (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                        <span>{t('comm.bell.openItem')}</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>
              </DropdownMenuItem>
            ))
          )}
        </div>

        {user && (
          <div className="shrink-0 border-t border-border-subtle bg-surface-muted/40 p-2">
            <DropdownMenuItem
              render={<Link to="/account/notifications" />}
              className="min-h-11 justify-center text-caption font-semibold text-emerald-800"
            >
              {t('comm.bell.viewAllInAccount')}
            </DropdownMenuItem>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
