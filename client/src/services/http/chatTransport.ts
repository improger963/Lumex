import type {
  AdminChatsParams,
  ChatConversation,
  ChatMessage,
  Locale,
} from '../types';
import * as http from './chat';

/**
 * HTTP transport for support chat (V9 §3).
 *
 * Both sides talk to the server's `ChatEngine`. The visitor thread is resolved
 * from the binding cookie the server set, the inbox is filtered and
 * permission-checked there, and every message reaches the other side through
 * Reverb instead of a local event bus. No fallback: a support conversation that
 * silently lives in one browser is not a support conversation, and the visitor
 * would believe an operator had read their message (§6).
 *
 * Reads are pass-through. The order link (§3 order-related conversations) is a
 * server-validated column on the conversation row.
 */

/** A staff patch. `orderId` is validated by the server before it is written. */
export type ChatConversationPatch = {
  status?: ChatConversation['status'];
  assignedManagerId?: string | null;
  internalNotes?: string;
  orderId?: string | null;
};

export type VisitorChatThread = http.VisitorChatThread;

export const chatTransport = {
  // ---------------------------------------------------------------- VISITOR

  /** This browser's thread, or an empty one the widget renders as a profile form. */
  getVisitorThread(visitorId: string): Promise<VisitorChatThread> {
    return http.getVisitorChatConversation(visitorId);
  },

  // Both writers below always answer with a thread — opening one is part of the
  // operation — so their return type is inferred rather than annotated with the
  // nullable {@link VisitorChatThread}: callers may read `.conversation.id`
  // without a guard.
  /** Opens or updates the bound thread from the visitor profile. */
  startThread(payload: {
    visitorId: string;
    name: string;
    contact: string;
    locale?: Locale;
  }) {
    return http.startOrUpdateVisitorChat(payload);
  },

  /** A customer message. The server replies with the whole thread. */
  sendMessage(payload: {
    visitorId: string;
    name?: string;
    contact?: string;
    text: string;
    locale?: Locale;
  }) {
    return http.sendVisitorChatMessage(payload);
  },

  /** The widget opened, so the visitor's side is read. */
  async markRead(visitorId: string): Promise<void> {
    await http.markVisitorChatRead(visitorId);
  },

  // ------------------------------------------------------------------ STAFF

  /** Inbox rows, newest activity first, in the staff projection. */
  listConversations(params: AdminChatsParams = {}): Promise<ChatConversation[]> {
    return http.adminGetChatConversations(params);
  },

  /** One thread with its transcript. Opening it is the admin read receipt. */
  getThread(conversationId: string): Promise<{
    conversation: ChatConversation;
    messages: ChatMessage[];
  }> {
    return http.adminGetChatMessages(conversationId);
  },

  /** A manager's answer, returned with the thread it updated. */
  reply(
    conversationId: string,
    text: string,
  ): Promise<{ conversation: ChatConversation; message: ChatMessage }> {
    return http.adminReplyChatMessage(conversationId, text);
  },

  /** Status, assignee, internal note and the order the thread is about. */
  updateConversation(
    conversationId: string,
    patch: ChatConversationPatch,
  ): Promise<ChatConversation> {
    return http.adminUpdateChatConversation(conversationId, patch);
  },

  /** Who can be handed a thread — capability-driven, not role-name-driven. */
  staffOptions(): Promise<{ id: string; name: string; role: string }[]> {
    return http.adminGetStaffUsers();
  },
};