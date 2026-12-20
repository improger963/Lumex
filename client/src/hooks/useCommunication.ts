import { useEffect } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  getOrCreateVisitorId,
  isNotificationLocallyPushed,
  showLocalWebPushNotification,
} from '../lib/notifications';
import {
  invalidateDomain,
  queryKeys,
} from '../lib/queryKeys';
import { api } from '../services/apiClient';
import { getRealtimeClient, useTopic } from '../services/realtime';
import type {
  AdminChatsParams,
  ChatConversationStatus,
  NotificationTemplateKey,
  OutboxQueryParams,
  UpdateNotificationPreferencesPayload,
} from '../services/types';
import { useAuthStore } from '../store/authStore';
import { useUiStore } from '../store/uiStore';

// ---------------- CUSTOMER & VISITOR HOOKS ----------------

export function useMyNotificationPreferences() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.myNotificationPreferences(userId),
    queryFn: () => api.getMyNotificationPreferences(),
    enabled: Boolean(userId),
  });
}

export function useUpdateMyNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateNotificationPreferencesPayload) =>
      api.updateMyNotificationPreferences(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'outboxChanged');
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useMyMessageHistory() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.myMessageHistory(userId),
    queryFn: () => api.getMyMessageHistory(),
    enabled: Boolean(userId),
  });
}

export function useInAppNotifications() {
  const userId = useAuthStore((s) => s.user?.id);
  const visitorId = getOrCreateVisitorId();
  return useQuery({
    // The key keeps the browser's identity for cache separation; the request
    // itself carries none (audit F08) — the server reads the session and the
    // guest-access cookie it issued.
    queryKey: queryKeys.inAppNotifications(userId, visitorId),
    queryFn: () => api.getInAppNotifications(),
    staleTime: 60_000,
  });
}

export function useMarkInAppNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.markInAppNotificationRead(id),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useMarkAllInAppNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.markAllInAppNotificationsRead(),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

// ---------------- LIVE CHAT (VISITOR) ----------------

/**
 * BUG-009 — bounded fallback cadence. Guests and disconnected tabs can never
 * authorize `private-chat.{uuid}`, so while the Reverb path is unavailable the
 * widget reconciles missed messages over HTTP. 15s keeps the visitor chat
 * budget far below the 60/min server throttle; realtime delivery stops it
 * entirely the moment the channel goes live.
 */
const CHAT_FALLBACK_POLL_MS = 15_000;

export function useVisitorChat(visitorId: string) {
  return useQuery({
    queryKey: queryKeys.visitorChat(visitorId),
    queryFn: () => api.getVisitorChatConversation(visitorId),
    enabled: Boolean(visitorId),
    staleTime: 5_000,
    refetchInterval: (query) => {
      const conversationId = query.state.data?.conversation?.id;
      if (!conversationId) return false;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return false;
      }
      return getRealtimeClient().isRealtimeTopicLive(`chat:${conversationId}`)
        ? false
        : CHAT_FALLBACK_POLL_MS;
    },
  });
}

export function useStartVisitorChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      visitorId: string;
      name: string;
      contact: string;
      locale?: 'hy' | 'ru';
    }) => api.startOrUpdateVisitorChat(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'chatChanged');
    },
  });
}

export function useSendVisitorChatMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      visitorId: string;
      name?: string;
      contact?: string;
      text: string;
      locale?: 'hy' | 'ru';
    }) => api.sendVisitorChatMessage(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'chatChanged');
    },
  });
}

export function useMarkVisitorChatRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (visitorId: string) => api.markVisitorChatRead(visitorId),
    onSuccess: (_data, visitorId) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.visitorChat(visitorId),
      });
    },
  });
}

// ---------------- ADMIN OUTBOX, TEMPLATES & CHATS ----------------

export function useAdminOutbox(params: OutboxQueryParams = {}) {
  return useQuery({
    queryKey: queryKeys.admin.outboxList(params),
    queryFn: () => api.adminGetOutbox(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminResendOutboxMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminResendOutboxMessage(id),
    onSuccess: () => {
      invalidateDomain(queryClient, 'outboxChanged');
    },
  });
}

export function useAdminNotificationTemplates() {
  return useQuery({
    queryKey: queryKeys.admin.notificationTemplates,
    queryFn: () => api.adminGetNotificationTemplates(),
  });
}

export function useAdminUpdateNotificationTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      payload,
    }: {
      key: NotificationTemplateKey;
      payload: {
        emailSubject: { hy: string; ru: string };
        emailBody: { hy: string; ru: string };
        smsBody: { hy: string; ru: string };
        expectedVersion?: number;
      };
    }) => api.adminUpdateNotificationTemplate(key, payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'outboxChanged');
    },
  });
}

export function useAdminChatConversations(params: AdminChatsParams = {}) {
  return useQuery({
    queryKey: queryKeys.admin.chatsList(params),
    queryFn: () => api.adminGetChatConversations(params),
    staleTime: 30_000,
  });
}

export function useAdminChatMessages(conversationId: string) {
  return useQuery({
    queryKey: queryKeys.admin.chatMessages(conversationId),
    queryFn: () => api.adminGetChatMessages(conversationId),
    enabled: Boolean(conversationId),
  });
}

export function useAdminReplyChatMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      conversationId,
      text,
    }: {
      conversationId: string;
      text: string;
    }) => api.adminReplyChatMessage(conversationId, text),
    onSuccess: () => {
      invalidateDomain(queryClient, 'chatChanged');
    },
  });
}

export function useAdminUpdateChatConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      conversationId,
      patch,
    }: {
      conversationId: string;
      patch: {
        status?: ChatConversationStatus;
        assignedManagerId?: string | null;
        internalNotes?: string;
        /** §3 order-related conversations. Server-only — see {@link isChatOrderLinkSupported}. */
        orderId?: string | null;
      };
    }) => api.adminUpdateChatConversation(conversationId, patch),
    onSuccess: () => {
      invalidateDomain(queryClient, 'chatChanged');
    },
  });
}

/**
 * Whether a thread can be linked to an order.
 *
 * The link lives on the conversation row and the server validates the order id
 * before writing it. HTTP is the only transport, so this is always true; the
 * predicate stays as the single source of truth for ChatsPage.
 */
export function isChatOrderLinkSupported(): boolean {
  return true;
}

export function useAdminStaffUsers() {
  return useQuery({
    queryKey: queryKeys.admin.staffUsers,
    queryFn: () => api.adminGetStaffUsers(),
    staleTime: 60_000,
  });
}

// ---------------- CROSS-TAB SYNC, WEB PUSH DELIVERY & DOCUMENT TITLE ----------------

export function useCrossTabSync(): void {
  const role = useAuthStore((s) => s.role);
  const isStaff = role === 'admin' || role === 'manager';

  useTopic('public');
  useTopic('admin', isStaff);
}

export function useCommunicationSync() {
  const lang = useUiStore((s) => s.lang);
  const userId = useAuthStore((s) => s.user?.id);
  const visitorId = getOrCreateVisitorId();
  const { data: notifications = [] } = useInAppNotifications();
  const { data: visitorChat } = useVisitorChat(visitorId);

  useCrossTabSync();
  useTopic(userId ? `customer:${userId}` : `customer:visitor:${visitorId}`);
  const activeConversationId = visitorChat?.conversation?.id;
  useEffect(() => {
    if (activeConversationId) {
      getRealtimeClient().registerOwnedChatConversation(activeConversationId);
    }
  }, [activeConversationId]);
  useTopic(
    activeConversationId ? `chat:${activeConversationId}` : null,
    Boolean(activeConversationId),
  );

  // Deliver local Web Push notifications for unread unpushed back-in-stock alerts
  useEffect(() => {
    for (const item of notifications) {
      if (
        item.type === 'back_in_stock' &&
        !item.read &&
        !isNotificationLocallyPushed(item.id)
      ) {
        showLocalWebPushNotification({
          id: item.id,
          title: item.title[lang] || item.title.hy,
          body: item.body[lang] || item.body.hy,
          linkUrl: item.linkUrl,
        });
      }
    }
  }, [notifications, lang]);

  // Reflect unread count on document.title without disturbing SEO metadata
  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const unreadChat = visitorChat?.conversation?.unreadByVisitor ?? 0;
  const totalUnread = Math.max(unreadNotifs, unreadChat);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const applyBadge = () => {
      const cleanTitle = document.title.replace(/^\(\d+\)\s*/, '');
      document.title =
        totalUnread > 0 ? `(${totalUnread}) ${cleanTitle}` : cleanTitle;
    };
    const timer = setTimeout(applyBadge, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [totalUnread]);
}
