import type {
  AdminChatsParams,
  ChatConversation,
  ChatMessage,
  Locale,
} from '../types';
import { request } from './client';

/**
 * Support chat over `/api/v1/chat` (visitor) and `/api/v1/admin/chat` (inbox),
 * V9 §3.
 *
 * Two projections of one row, and the split is enforced server-side: the visitor
 * endpoints never carry `internalNotes` or the assignment, so the widget cannot
 * leak them by forgetting to strip a key. This module therefore normalizes only
 * what the client type calls optional — a `null` from the server becomes an
 * absent key, which is what `field?: string` means — and never re-shapes copy.
 *
 * Ownership is not a client concern either: the thread is resolved from the
 * server-issued binding cookie (or the session for a signed-in customer), so the
 * `visitorId` here identifies the browser, not a credential that unlocks another
 * shopper's transcript.
 */

const VISITOR = '/chat';
const ADMIN = '/admin/chat';

interface BackendConversationWire {
  id: string;
  visitorId: string;
  visitorName: string;
  visitorContact: string;
  userId?: string | null;
  status: ChatConversation['status'];
  assignedManagerId?: string | null;
  assignedManagerName?: string | null;
  internalNotes?: string | null;
  /** §3 order-related conversations — additive to the demo type. */
  orderId?: string | null;
  orderNumber?: string | null;
  unreadByAdmin: number;
  unreadByVisitor: number;
  lastMessagePreview?: string | null;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

type BackendMessageWire = ChatMessage;

/**
 * `null` and "not set" are the same statement to a React prop, so the optional
 * staff columns (`assignedManagerId`, `internalNotes`, the order link) are dropped
 * rather than forwarded as nulls the client type does not admit.
 */
function normalizeConversation(row: BackendConversationWire): ChatConversation {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== null && value !== undefined) out[key] = value;
  }
  return out as unknown as ChatConversation;
}

function normalizeMessages(rows: BackendMessageWire[]): ChatMessage[] {
  return rows.map((row) => ({ ...row }));
}

// ---------------------------------------------------------------- VISITOR

export interface VisitorChatThread {
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  withinWorkingHours: boolean;
}

/**
 * What an opened or updated thread answers with: never empty, because creating
 * the conversation is part of the operation. Spelled out separately so a caller
 * that just wrote a message can read `.conversation.id` without a null guard.
 */
export type OpenedChatThread = Omit<VisitorChatThread, 'conversation'> & {
  conversation: ChatConversation;
};

/**
 * The thread this browser owns, or an empty one. A browser with nothing to show
 * gets `{conversation: null, messages: []}` — that is the signal the widget reads
 * to render its profile form, not a 404.
 */
export function getVisitorChatConversation(visitorId: string): Promise<VisitorChatThread> {
  return request<{
    conversation: BackendConversationWire | null;
    messages: BackendMessageWire[];
    withinWorkingHours: boolean;
  }>(`${VISITOR}/conversation`, { query: { visitorId }, anonymous: true }).then((thread) => ({
    conversation: thread.conversation ? normalizeConversation(thread.conversation) : null,
    messages: normalizeMessages(thread.messages),
    withinWorkingHours: thread.withinWorkingHours,
  }));
}

/**
 * Saves the visitor profile: opens the thread or updates the bound one. Returns
 * 200 either way — the widget treats it as "the profile step succeeded".
 */
export function startOrUpdateVisitorChat(payload: {
  visitorId: string;
  name: string;
  contact: string;
  locale?: Locale;
}): Promise<OpenedChatThread> {
  return request<{
    conversation: BackendConversationWire;
    messages: BackendMessageWire[];
    withinWorkingHours: boolean;
  }>(`${VISITOR}/conversation`, {
    method: 'POST',
    body: payload,
    anonymous: true,
  }).then((thread) => ({
    conversation: normalizeConversation(thread.conversation),
    messages: normalizeMessages(thread.messages),
    withinWorkingHours: thread.withinWorkingHours,
  }));
}

/** A customer message; the widget sends the profile in the same request when new. */
export function sendVisitorChatMessage(payload: {
  visitorId: string;
  name?: string;
  contact?: string;
  text: string;
  locale?: Locale;
}): Promise<OpenedChatThread> {
  return request<{
    conversation: BackendConversationWire;
    messages: BackendMessageWire[];
    withinWorkingHours: boolean;
  }>(`${VISITOR}/messages`, {
    method: 'POST',
    body: payload,
    anonymous: true,
  }).then((thread) => ({
    conversation: normalizeConversation(thread.conversation),
    messages: normalizeMessages(thread.messages),
    withinWorkingHours: thread.withinWorkingHours,
  }));
}

/** The widget opened, so the visitor's side is read. 204, no body. */
export async function markVisitorChatRead(visitorId: string): Promise<void> {
  await request<void>(`${VISITOR}/read`, {
    method: 'POST',
    body: { visitorId },
    anonymous: true,
  });
}

// ------------------------------------------------------------------ STAFF

/** Inbox rows, newest activity first, in the staff projection. */
export function adminGetChatConversations(params: AdminChatsParams = {}): Promise<ChatConversation[]> {
  return request<BackendConversationWire[]>(`${ADMIN}/conversations`, {
    query: {
      status: params.status === 'all' ? undefined : params.status,
      assignedManagerId: params.assignedManagerId,
      q: params.q,
    },
  }).then((rows) => rows.map(normalizeConversation));
}

/** One thread with its transcript. Opening it IS the admin read receipt. */
export function adminGetChatMessages(
  conversationId: string,
): Promise<{ conversation: ChatConversation; messages: ChatMessage[] }> {
  return request<{
    conversation: BackendConversationWire;
    messages: BackendMessageWire[];
  }>(`${ADMIN}/conversations/${encodeURIComponent(conversationId)}`).then((thread) => ({
    conversation: normalizeConversation(thread.conversation),
    messages: normalizeMessages(thread.messages),
  }));
}

/** A manager's answer. Returns the thread and the message that was posted. */
export function adminReplyChatMessage(
  conversationId: string,
  text: string,
): Promise<{ conversation: ChatConversation; message: ChatMessage }> {
  return request<{
    conversation: BackendConversationWire;
    message: BackendMessageWire;
  }>(`${ADMIN}/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    body: { text },
  }).then((res) => ({
    conversation: normalizeConversation(res.conversation),
    message: { ...res.message },
  }));
}

/**
 * Status, assignee, internal note and the order the thread is about. Keys are
 * presence-sensitive: an omitted `internalNotes` leaves the note alone, an explicit
 * empty string clears it, so the patch is forwarded as authored.
 */
export function adminUpdateChatConversation(
  conversationId: string,
  patch: {
    status?: ChatConversation['status'];
    assignedManagerId?: string | null;
    internalNotes?: string;
    orderId?: string | null;
  },
): Promise<ChatConversation> {
  return request<BackendConversationWire>(
    `${ADMIN}/conversations/${encodeURIComponent(conversationId)}`,
    { method: 'PATCH', body: patch },
  ).then(normalizeConversation);
}

/** Who can be handed a thread — capability-driven, not role-name-driven. */
export function adminGetStaffUsers(): Promise<{ id: string; name: string; role: string }[]> {
  return request<{ id: string; name: string; role: string }[]>(`${ADMIN}/staff`);
}