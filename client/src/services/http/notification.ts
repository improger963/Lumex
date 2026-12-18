import type {
  InAppNotification,
  NotificationPreferences,
  NotificationTemplate,
  NotificationTemplateKey,
  OutboxMessage,
  OutboxQueryParams,
  Paginated,
  UpdateNotificationPreferencesPayload,
} from '../types';
import { request } from './client';

/**
 * Communication self-service and the delivery ledger over `/api/v1` (V9 §3).
 *
 * Three surfaces live here because they share one identity model:
 *
 * - the **bell** (`/notifications`) — public and guest-capable, because a shopper
 *   who ordered without an account still has to see its status change. Identity is
 *   the session, with `email`/`visitorId` only as claims a guest browser can make;
 *   the server always prefers the session, so a claim cannot widen who is served.
 * - the **account** (`/account/notification-preferences`, `/account/messages`) —
 *   no id in either URL on purpose: the recipient is whoever the session belongs to.
 * - the **ledger** (`/admin/outbox`, `/admin/notification-templates`) — rows
 *   addressed by uuid, and a resend creates a new row rather than editing the old
 *   outcome, so the trail of what was actually sent stays honest.
 *
 * `error` and `attempts` ride along on a ledger row and are the reason the backend
 * ledger is trustworthy: a parked row states which transport stopped it, instead of
 * the demo's only possible outcome (a simulated success).
 */

const BELL = '/notifications';
const ACCOUNT = '/account';
const ADMIN = '/admin';

/** Who the bell answers for. A guest browser claims an email or a visitor id. */
export interface NotificationIdentity {
  email?: string;
  visitorId?: string;
}

interface BackendNotificationWire extends Omit<InAppNotification, 'title' | 'body'> {
  title?: Partial<Record<'hy' | 'ru', string>>;
  body?: Partial<Record<'hy' | 'ru', string>>;
}

/**
 * `title`/`body` stay `{hy, ru}` objects rather than being resolved to the reader's
 * locale: the bell keeps entries from before a language switch. The server omits an
 * empty side, and the client type requires both keys, so the pair is completed here.
 */
function normalizeNotification(row: BackendNotificationWire): InAppNotification {
  return {
    ...row,
    title: { hy: row.title?.hy ?? '', ru: row.title?.ru ?? '' },
    body: { hy: row.body?.hy ?? '', ru: row.body?.ru ?? '' },
  };
}

/** The wire form of a ledger row: `error` is null on a delivered message. */
type BackendOutboxWire = Omit<OutboxMessage, 'error'> & {
  error?: string | null;
};

/** Drops the null `error` so a delivered row does not carry an empty failure reason. */
function normalizeOutbox(row: BackendOutboxWire): OutboxMessage {
  const { error, ...rest } = row;
  return error ? { ...rest, error } : rest;
}

// -------------------------------------------------------------------- BELL

/**
 * Entries addressed to the caller. An unknown identity answers `[]` rather than
 * 401 — the widget polls before anybody signs in, and "nothing for you" is the
 * truthful answer for a browser the server has never seen.
 */
export function getInAppNotifications(
  params: NotificationIdentity = {},
): Promise<InAppNotification[]> {
  return request<BackendNotificationWire[]>(BELL, {
    query: { email: params.email, visitorId: params.visitorId },
    anonymous: true,
  }).then((rows) => rows.map(normalizeNotification));
}

/**
 * Marks one entry read. Ownership is checked before the write, so somebody else's
 * uuid answers 403 and leaves the row untouched — the id is never a capability.
 */
export function markInAppNotificationRead(
  id: string,
  params: NotificationIdentity = {},
): Promise<InAppNotification> {
  return request<BackendNotificationWire>(`${BELL}/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
    body: { email: params.email, visitorId: params.visitorId },
    anonymous: true,
  }).then(normalizeNotification);
}

/** Reports how many entries actually flipped, so the badge can be reconciled. */
export function markAllInAppNotificationsRead(
  params: NotificationIdentity = {},
): Promise<{ ok: true; count: number }> {
  return request<{ ok: true; count: number }>(`${BELL}/read-all`, {
    method: 'POST',
    body: { email: params.email, visitorId: params.visitorId },
    anonymous: true,
  });
}

// ----------------------------------------------------------------- ACCOUNT

/** The account's own opt-ins. Defaults are all-on until the customer changes them. */
export function getMyNotificationPreferences(): Promise<NotificationPreferences> {
  return request<NotificationPreferences>(`${ACCOUNT}/notification-preferences`);
}

/**
 * Replaces the five event groups. Contact details are read from the account, never
 * from this body: a request must not be able to point order confirmations at an
 * address the caller controls.
 */
export function updateMyNotificationPreferences(
  payload: UpdateNotificationPreferencesPayload,
): Promise<NotificationPreferences> {
  return request<NotificationPreferences>(`${ACCOUNT}/notification-preferences`, {
    method: 'PUT',
    body: payload,
  });
}

/** Everything addressed to this customer — signed-in rows plus guest-order rows. */
export function getMyMessageHistory(): Promise<OutboxMessage[]> {
  return request<BackendOutboxWire[]>(`${ACCOUNT}/messages`).then((rows) =>
    rows.map(normalizeOutbox),
  );
}

// ------------------------------------------------------------------ LEDGER

function outboxQuery(params: OutboxQueryParams): Record<string, unknown> {
  return {
    // `all` is the screen's "no filter" choice; the server has no such value.
    channel: params.channel === 'all' ? undefined : params.channel,
    status: params.status === 'all' ? undefined : params.status,
    templateKey: params.templateKey === 'all' ? undefined : params.templateKey,
    from: params.from,
    to: params.to,
    q: params.q,
    page: params.page,
    pageSize: params.pageSize,
  };
}

/** The ledger as a filtered, paginated query — not a page of everything. */
export function adminGetOutbox(params: OutboxQueryParams = {}): Promise<Paginated<OutboxMessage>> {
  return request<Paginated<BackendOutboxWire>>(`${ADMIN}/outbox`, { query: outboxQuery(params) }).then(
    (page) => ({ ...page, items: page.items.map(normalizeOutbox) }),
  );
}

/** The whole filtered set, not one page — what the CSV export writes. */
export function adminExportOutbox(params: OutboxQueryParams = {}): Promise<OutboxMessage[]> {
  return request<BackendOutboxWire[]>(`${ADMIN}/outbox/export`, { query: outboxQuery(params) }).then(
    (rows) => rows.map(normalizeOutbox),
  );
}

/**
 * Resend is a NEW row carrying `resentCount + 1`, re-rendered from the stored
 * variables against the current template — so fixing the wording and resending
 * actually sends the fix, while the first attempt keeps its own outcome.
 */
export function adminResendOutboxMessage(id: string): Promise<OutboxMessage> {
  return request<BackendOutboxWire>(`${ADMIN}/outbox/${encodeURIComponent(id)}/resend`, {
    method: 'POST',
  }).then(normalizeOutbox);
}

/** Every template key in enum order, stored copy over the shipped defaults. */
export function adminGetNotificationTemplates(): Promise<NotificationTemplate[]> {
  return request<NotificationTemplate[]>(`${ADMIN}/notification-templates`);
}

/**
 * Saves the copy every future customer receives. `expectedVersion` is the
 * optimistic-lock token from the listing: a stale editor answers 409
 * VERSION_CONFLICT and writes nothing, instead of silently overwriting a colleague.
 */
export function adminUpdateNotificationTemplate(
  key: NotificationTemplateKey,
  payload: {
    emailSubject: { hy: string; ru: string };
    emailBody: { hy: string; ru: string };
    smsBody: { hy: string; ru: string };
    expectedVersion?: number;
  },
): Promise<NotificationTemplate> {
  return request<NotificationTemplate>(
    `${ADMIN}/notification-templates/${encodeURIComponent(key)}`,
    { method: 'PUT', body: payload },
  );
}