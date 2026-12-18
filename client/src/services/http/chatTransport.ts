import type {
  AdminChatsParams,
  ChatConversation,
  ChatMessage,
  Locale,
} from '../types';
import { ApiError } from '../types';
import * as mock from '../mockApi';
import * as http from './chat';
import { getApiTransport } from './client';

/**
 * Transport selector for support chat (V9 §3).
 *
 * - `VITE_API_TRANSPORT=mock` (default): the widget and the inbox read and write
 *   the IndexedDB chat stores, including the auto-reply the demo generates.
 * - `VITE_API_TRANSPORT=http`: both sides talk to the server's `ChatEngine`. The
 *   visitor thread is resolved from the binding cookie the server set, the inbox
 *   is filtered and permission-checked there, and every message reaches the other
 *   side through Reverb instead of a local event bus. No fallback to mock: a
 *   support conversation that silently lives in one browser is not a support
 *   conversation, and the visitor would believe an operator had read their message.
 *
 * Reads are pass-through in both modes. The only asymmetry is the order link (§3
 * order-related conversations): the demo's conversation row has no order column,
 * so attaching one offline is refused rather than dropped.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/** A staff patch. `orderId` is server-only — see {@link updateConversation}. */
export type ChatConversationPatch = {
  status?: ChatConversation['status'];
  assignedManagerId?: string | null;
  internalNotes?: string;
  orderId?: string | null;
};

export type VisitorChatThread = http.VisitorChatThread;

export const chatTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---------------------------------------------------------------- VISITOR

  /** This browser's thread, or an empty one the widget renders as a profile form. */
  getVisitorThread(visitorId: string): Promise<VisitorChatThread> {
    if (mode() !== 'http') return mock.getVisitorChatConversation(visitorId);
    return http.getVisitorChatConversation(visitorId);
  },

  // Both writers below always answer with a thread — opening one is part of the
  // operation — so their return type is inferred rather than annotated with the
  // nullable {@link VisitorChatThread}: callers may read `.conversation.id`
  // without a guard, exactly as they do against the demo.
  /** Opens or updates the bound thread from the visitor profile. */
  startThread(payload: {
    visitorId: string;
    name: string;
    contact: string;
    locale?: Locale;
  }) {
    if (mode() !== 'http') return mock.startOrUpdateVisitorChat(payload);
    return http.startOrUpdateVisitorChat(payload);
  },

  /** A customer message. The server replies with the whole thread, as the demo does. */
  sendMessage(payload: {
    visitorId: string;
    name?: string;
    contact?: string;
    text: string;
    locale?: Locale;
  }) {
    if (mode() !== 'http') return mock.sendVisitorChatMessage(payload);
    return http.sendVisitorChatMessage(payload);
  },

  /** The widget opened, so the visitor's side is read. */
  async markRead(visitorId: string): Promise<void> {
    if (mode() !== 'http') {
      await mock.markVisitorChatRead(visitorId);
      return;
    }
    await http.markVisitorChatRead(visitorId);
  },

  // ------------------------------------------------------------------ STAFF

  /** Inbox rows, newest activity first, in the staff projection. */
  listConversations(params: AdminChatsParams = {}): Promise<ChatConversation[]> {
    if (mode() !== 'http') return mock.adminGetChatConversations(params);
    return http.adminGetChatConversations(params);
  },

  /** One thread with its transcript. Opening it is the admin read receipt. */
  getThread(conversationId: string): Promise<{
    conversation: ChatConversation;
    messages: ChatMessage[];
  }> {
    if (mode() !== 'http') return mock.adminGetChatMessages(conversationId);
    return http.adminGetChatMessages(conversationId);
  },

  /** A manager's answer, returned with the thread it updated. */
  reply(
    conversationId: string,
    text: string,
  ): Promise<{ conversation: ChatConversation; message: ChatMessage }> {
    if (mode() !== 'http') return mock.adminReplyChatMessage(conversationId, text);
    return http.adminReplyChatMessage(conversationId, text);
  },

  /** Status, assignee, internal note and the order the thread is about. */
  updateConversation(
    conversationId: string,
    patch: ChatConversationPatch,
  ): Promise<ChatConversation> {
    if (mode() !== 'http') {
      if (patch.orderId !== undefined) {
        return Promise.reject(
          new ApiError(
            501,
            'NOT_IMPLEMENTED',
            'Linking a conversation to an order requires VITE_API_TRANSPORT=http',
          ),
        );
      }
      return mock.adminUpdateChatConversation(conversationId, patch);
    }
    return http.adminUpdateChatConversation(conversationId, patch);
  },

  /** Who can be handed a thread — capability-driven, not role-name-driven. */
  staffOptions(): Promise<{ id: string; name: string; role: string }[]> {
    if (mode() !== 'http') return mock.adminGetStaffUsers();
    return http.adminGetStaffUsers();
  },
};