import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import {
  useInAppNotifications,
  useMarkAllInAppNotificationsRead,
  useMarkInAppNotificationRead,
} from '../../hooks/useCommunication';
import { cn, formatDateTime } from '../../lib/utils';
import type { InAppNotification, Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function NotificationBell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);

  const { data: notifications = [] } = useInAppNotifications();
  const markRead = useMarkInAppNotificationRead();
  const markAllRead = useMarkAllInAppNotificationsRead();

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const totalUnread = unreadNotifs;

  const handleNotificationClick = (item: InAppNotification) => {
    if (!item.read) {
      markRead.mutate(item.id);
    }
    if (item.linkUrl === '#open-chat') {
      window.dispatchEvent(new CustomEvent('lumex:open-chat'));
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
            aria-label={t('comm.bell.ariaLabel')}
            className="relative inline-flex size-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          />
        }
      >
        <Bell className="size-4" aria-hidden="true" />
        {totalUnread > 0 && (
          <span
            data-testid="notification-bell-badge"
            className="absolute top-1 right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 font-sans text-[10px] font-bold text-white tabular-nums"
          >
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="w-[min(92vw,360px)] overflow-hidden p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
          <p className="font-heading text-small font-bold text-ink">
            {t('comm.bell.title')}
          </p>
          {unreadNotifs > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="notification-mark-all-read"
              onClick={() => markAllRead.mutate()}
              disabled={markAllRead.isPending}
              className="h-7 gap-1 px-2 text-caption text-emerald-700 hover:bg-emerald-50"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              <span>{t('comm.bell.markAllRead')}</span>
            </Button>
          )}
        </div>

        <div className="max-h-80 divide-y divide-border-subtle overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center text-small text-ink-muted">
              {t('comm.bell.empty')}
            </div>
          ) : (
            notifications.slice(0, 15).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`notification-item-${item.id}`}
                onClick={() => handleNotificationClick(item)}
                className={cn(
                  'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted',
                  !item.read && 'bg-emerald-50/45',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    item.read ? 'bg-border-strong' : 'bg-emerald-600',
                  )}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-small font-semibold text-ink">
                    {item.title[lang] || item.title.hy}
                  </p>
                  <p className="line-clamp-2 text-caption text-ink-muted">
                    {item.body[lang] || item.body.hy}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-subtle tabular-nums">
                    <span>{formatDateTime(item.createdAt, lang)}</span>
                    {item.linkUrl && (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <span>{t('comm.bell.openItem')}</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {user && (
          <div className="border-t border-border-subtle bg-surface-muted/40 px-4 py-2.5 text-center">
            <Link
              to="/account/notifications"
              className="inline-flex min-h-9 items-center justify-center text-caption font-semibold text-emerald-700 hover:underline"
            >
              {t('comm.bell.viewAllInAccount')}
            </Link>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
