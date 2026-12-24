import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AdminPage } from '../../components/admin/AdminPage';
import { Badge } from '../../components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useAdminStats } from '../../features/admin';
import { can, type Capability } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import { ChatsPanel } from './ChatsPage';
import {
  BackInStockPanel,
  CallbacksPanel,
  NewsletterPanel,
  ReviewsPanel,
} from './ModerationPage';
import { OutboxPanel } from './OutboxPage';

/**
 * Phase 04 §7 — the single communication workspace.
 *
 * Live chat, reviews, callback requests, back-in-stock subscriptions,
 * newsletter subscribers and the notification history are tabs of one page.
 * Only the active tab is mounted, so switching tabs never fetches the other
 * surfaces. The tab lives in the `tab` URL param, which keeps the selected
 * conversation (`conv`) and the pending filters stable across reloads.
 *
 * Role-specific access is preserved per tab: each tab carries the capability
 * its old standalone route required (`chats`, `moderation`, `outbox`), so a
 * tab the staff member cannot open is not shown and never fetched.
 */

type WorkspaceTab =
  | 'chat'
  | 'reviews'
  | 'callbacks'
  | 'backInStock'
  | 'newsletter'
  | 'history';

const TAB_VALUES: WorkspaceTab[] = [
  'chat',
  'reviews',
  'callbacks',
  'backInStock',
  'newsletter',
  'history',
];

const TAB_CAPABILITIES: Record<WorkspaceTab, Capability> = {
  chat: 'chats',
  reviews: 'moderation',
  callbacks: 'moderation',
  backInStock: 'moderation',
  newsletter: 'moderation',
  history: 'outbox',
};

export function CommunicationWorkspacePage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);

  // Queue badges come from the same lightweight stats endpoint the sidebar
  // reads — no tab data is fetched here, so a badge never forces a tab query.
  const statsQuery = useAdminStats();
  const badges: Partial<Record<WorkspaceTab, number>> = {
    chat: statsQuery.data?.unreadChats ?? 0,
    reviews: statsQuery.data?.pendingReviews ?? 0,
    callbacks: statsQuery.data?.pendingCallbacks ?? 0,
    history:
      (statsQuery.data?.queuedOutbox ?? 0) +
      (statsQuery.data?.failedOutbox ?? 0),
  };

  const visibleTabs = TAB_VALUES.filter((value) => can(role, TAB_CAPABILITIES[value]));

  const tabParam = searchParams.get('tab') ?? '';
  const tab: WorkspaceTab = visibleTabs.includes(tabParam as WorkspaceTab)
    ? (tabParam as WorkspaceTab)
    : (visibleTabs[0] ?? 'chat');

  const setTab = (next: WorkspaceTab) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.set('tab', next);
      return params;
    }, { replace: true });
  };

  return (
    <AdminPage title={t('admin.communication.title')}>
      {visibleTabs.length > 0 && (
        <Tabs value={tab} onValueChange={(value) => setTab(value as WorkspaceTab)}>
          <TabsList className="w-full max-w-full overflow-x-auto sm:w-fit">
            {visibleTabs.map((value) => {
              const badge = badges[value] ?? 0;
              return (
                <TabsTrigger key={value} value={value}>
                  <span>{t(`admin.communication.tabs.${value}`)}</span>
                  {badge > 0 && (
                    <Badge
                      variant="default"
                      className="font-sans text-micro tabular-nums"
                    >
                      {badge}
                    </Badge>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
      )}

      {tab === 'chat' && visibleTabs.includes('chat') && <ChatsPanel />}
      {tab === 'reviews' && visibleTabs.includes('reviews') && <ReviewsPanel />}
      {tab === 'callbacks' && visibleTabs.includes('callbacks') && <CallbacksPanel />}
      {tab === 'backInStock' && visibleTabs.includes('backInStock') && <BackInStockPanel />}
      {tab === 'newsletter' && visibleTabs.includes('newsletter') && <NewsletterPanel />}
      {tab === 'history' && visibleTabs.includes('history') && <OutboxPanel />}
    </AdminPage>
  );
}