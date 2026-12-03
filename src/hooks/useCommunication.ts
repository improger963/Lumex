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
  subscribeCommEvents,
} from '../lib/notifications';
import {
  invalidateDomain,
  queryKeys,
  subscribeCrossTabDomainSync,
} from '../lib/queryKeys';
import { api } from '../services/apiClient';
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
      void queryClient.invalidateQueries({
        queryKey: queryKeys.myNotificationPreferences(),
      });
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
    queryKey: queryKeys.inAppNotifications(userId, visitorId),
    queryFn: () => api.getInAppNotifications({ visitorId }),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
}

export function useMarkInAppNotificationRead() {
  const queryClient = useQueryClient();
  const visitorId = getOrCreateVisitorId();
  return useMutation({
    mutationFn: (id: string) =>
      api.markInAppNotificationRead(id, { visitorId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.inAppNotifications(),
      });
    },
  });
}

export function useMarkAllInAppNotificationsRead() {
  const queryClient = useQueryClient();
  const visitorId = getOrCreateVisitorId();
  return useMutation({
    mutationFn: () => api.markAllInAppNotificationsRead({ visitorId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.inAppNotifications(),
      });
    },
  });
}

// ---------------- LIVE CHAT (VISITOR) ----------------

export function useVisitorChat(visitorId: string) {
  return useQuery({
    queryKey: queryKeys.visitorChat(visitorId),
    queryFn: () => api.getVisitorChatConversation(visitorId),
    enabled: Boolean(visitorId),
    staleTime: 5_000,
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
    refetchInterval: 15_000,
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
      };
    }) => api.adminUpdateChatConversation(conversationId, patch),
    onSuccess: () => {
      invalidateDomain(queryClient, 'chatChanged');
    },
  });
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
  const queryClient = useQueryClient();

  useEffect(() => {
    return subscribeCrossTabDomainSync(queryClient);
  }, [queryClient]);
}

export function useCommunicationSync() {
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang);
  const visitorId = getOrCreateVisitorId();
  const { data: notifications = [] } = useInAppNotifications();
  const { data: visitorChat } = useVisitorChat(visitorId);

  useCrossTabSync();

  useEffect(() => {
    return subscribeCommEvents((event) => {
      if (event.type === 'CHAT_UPDATED') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.visitorChat() });
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.chats });
        if (event.conversationId) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.admin.chatMessages(event.conversationId),
          });
        }
      } else if (event.type === 'NOTIFICATION_CREATED') {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.inAppNotifications(),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.admin.backInStock,
        });
      } else if (event.type === 'OUTBOX_CREATED') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.outbox });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.myMessageHistory(),
        });
      } else if (event.type === 'SETTINGS_UPDATED') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.storeSettings });
      }
    });
  }, [queryClient]);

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
