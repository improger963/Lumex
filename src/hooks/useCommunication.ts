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
    queryKey: ['my-notification-preferences', userId],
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
        queryKey: ['my-notification-preferences'],
      });
    },
  });
}

export function useMyMessageHistory() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: ['my-message-history', userId],
    queryFn: () => api.getMyMessageHistory(),
    enabled: Boolean(userId),
  });
}

export function useInAppNotifications() {
  const userId = useAuthStore((s) => s.user?.id);
  const visitorId = getOrCreateVisitorId();
  return useQuery({
    queryKey: ['in-app-notifications', userId ?? 'guest', visitorId],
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
        queryKey: ['in-app-notifications'],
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
        queryKey: ['in-app-notifications'],
      });
    },
  });
}

// ---------------- LIVE CHAT (VISITOR) ----------------

export function useVisitorChat(visitorId: string) {
  return useQuery({
    queryKey: ['visitor-chat', visitorId],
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
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['visitor-chat', vars.visitorId],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'chats'] });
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
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['visitor-chat', vars.visitorId],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'chats'] });
    },
  });
}

export function useMarkVisitorChatRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (visitorId: string) => api.markVisitorChatRead(visitorId),
    onSuccess: (_data, visitorId) => {
      void queryClient.invalidateQueries({
        queryKey: ['visitor-chat', visitorId],
      });
    },
  });
}

// ---------------- ADMIN OUTBOX, TEMPLATES & CHATS ----------------

export function useAdminOutbox(params: OutboxQueryParams = {}) {
  return useQuery({
    queryKey: ['admin', 'outbox', params],
    queryFn: () => api.adminGetOutbox(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminResendOutboxMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminResendOutboxMessage(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
    },
  });
}

export function useAdminNotificationTemplates() {
  return useQuery({
    queryKey: ['admin', 'notification-templates'],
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
      };
    }) => api.adminUpdateNotificationTemplate(key, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'notification-templates'],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminChatConversations(params: AdminChatsParams = {}) {
  return useQuery({
    queryKey: ['admin', 'chats', params],
    queryFn: () => api.adminGetChatConversations(params),
    refetchInterval: 15_000,
  });
}

export function useAdminChatMessages(conversationId: string) {
  return useQuery({
    queryKey: ['admin', 'chat-messages', conversationId],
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
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'chat-messages', vars.conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'chats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['visitor-chat'] });
      void queryClient.invalidateQueries({
        queryKey: ['in-app-notifications'],
      });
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
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'chat-messages', vars.conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'chats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['visitor-chat'] });
    },
  });
}

export function useAdminStaffUsers() {
  return useQuery({
    queryKey: ['admin', 'staff-users'],
    queryFn: () => api.adminGetStaffUsers(),
    staleTime: 5 * 60 * 1000,
  });
}

// ---------------- CROSS-TAB SYNC, WEB PUSH DELIVERY & DOCUMENT TITLE ----------------

export function useCommunicationSync() {
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang);
  const visitorId = getOrCreateVisitorId();
  const { data: notifications = [] } = useInAppNotifications();
  const { data: visitorChat } = useVisitorChat(visitorId);

  useEffect(() => {
    return subscribeCommEvents((event) => {
      if (event.type === 'CHAT_UPDATED') {
        void queryClient.invalidateQueries({ queryKey: ['visitor-chat'] });
        void queryClient.invalidateQueries({ queryKey: ['admin', 'chats'] });
        if (event.conversationId) {
          void queryClient.invalidateQueries({
            queryKey: ['admin', 'chat-messages', event.conversationId],
          });
        }
      } else if (event.type === 'NOTIFICATION_CREATED') {
        void queryClient.invalidateQueries({
          queryKey: ['in-app-notifications'],
        });
        void queryClient.invalidateQueries({
          queryKey: ['admin', 'back-in-stock'],
        });
      } else if (event.type === 'OUTBOX_CREATED') {
        void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
        void queryClient.invalidateQueries({
          queryKey: ['my-message-history'],
        });
      } else if (event.type === 'SETTINGS_UPDATED') {
        void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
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
