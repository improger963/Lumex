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
import * as mock from '../mockApi';
import * as http from './notification';
import { getApiTransport } from './client';

/**
 * Transport selector for notifications and the delivery ledger (V9 §3).
 *
 * - `VITE_API_TRANSPORT=mock` (default): the bell, the account's message history
 *   and the outbox are IndexedDB rows, and a "sent" row means the demo's
 *   simulated delivery timer fired.
 *
 * - `VITE_API_TRANSPORT=http`: the bell reads rows the server actually wrote, the
 *   ledger reports what the transport really did — including the `error` and
 *   `attempts` a parked row carries — and a resend goes out again for real. No
 *   fallback to mock: the ledger's whole value is that it never claims a delivery
 *   that did not happen, and the demo's only possible outcome is a success.
 *
 * Identity is passed through untouched in both modes. The server prefers the
 * session over the `email`/`visitorId` claims, so a guest browser can ask for its
 * own entries and nothing else.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

/** Who the bell answers for. A guest browser claims an email or a visitor id. */
export type NotificationIdentity = http.NotificationIdentity;

export const notificationTransport = {
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ------------------------------------------------------------------- BELL

  getInAppNotifications(
    params: NotificationIdentity = {},
  ): Promise<InAppNotification[]> {
    if (mode() !== 'http') return mock.getInAppNotifications(params);
    return http.getInAppNotifications(params);
  },

  markRead(id: string, params: NotificationIdentity = {}): Promise<InAppNotification> {
    if (mode() !== 'http') return mock.markInAppNotificationRead(id, params);
    return http.markInAppNotificationRead(id, params);
  },

  markAllRead(params: NotificationIdentity = {}): Promise<{ ok: true; count: number }> {
    if (mode() !== 'http') return mock.markAllInAppNotificationsRead(params);
    return http.markAllInAppNotificationsRead(params);
  },

  // ---------------------------------------------------------------- ACCOUNT

  getPreferences(): Promise<NotificationPreferences> {
    if (mode() !== 'http') return mock.getMyNotificationPreferences();
    return http.getMyNotificationPreferences();
  },

  updatePreferences(payload: UpdateNotificationPreferencesPayload): Promise<NotificationPreferences> {
    if (mode() !== 'http') return mock.updateMyNotificationPreferences(payload);
    return http.updateMyNotificationPreferences(payload);
  },

  /** Everything addressed to this customer — signed-in rows plus guest-order rows. */
  getHistory(): Promise<OutboxMessage[]> {
    if (mode() !== 'http') return mock.getMyMessageHistory();
    return http.getMyMessageHistory();
  },

  // ----------------------------------------------------------------- LEDGER

  getOutbox(params: OutboxQueryParams = {}): Promise<Paginated<OutboxMessage>> {
    if (mode() !== 'http') return mock.adminGetOutbox(params);
    return http.adminGetOutbox(params);
  },

  /** The whole filtered set, not one page — what the CSV export writes. */
  exportOutbox(params: OutboxQueryParams = {}): Promise<OutboxMessage[]> {
    if (mode() !== 'http') return mock.adminExportOutbox(params);
    return http.adminExportOutbox(params);
  },

  /** A resend is a NEW row; the first attempt keeps its own outcome. */
  resendOutbox(id: string): Promise<OutboxMessage> {
    if (mode() !== 'http') return mock.adminResendOutboxMessage(id);
    return http.adminResendOutboxMessage(id);
  },

  getTemplates(): Promise<NotificationTemplate[]> {
    if (mode() !== 'http') return mock.adminGetNotificationTemplates();
    return http.adminGetNotificationTemplates();
  },

  updateTemplate(
    key: NotificationTemplateKey,
    payload: {
      emailSubject: { hy: string; ru: string };
      emailBody: { hy: string; ru: string };
      smsBody: { hy: string; ru: string };
      expectedVersion?: number;
    },
  ): Promise<NotificationTemplate> {
    if (mode() !== 'http') return mock.adminUpdateNotificationTemplate(key, payload);
    return http.adminUpdateNotificationTemplate(key, payload);
  },
};