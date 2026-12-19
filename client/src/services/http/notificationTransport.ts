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
import * as http from './notification';

/**
 * HTTP transport for notifications and the delivery ledger (V9 §3).
 *
 * The bell reads rows the server actually wrote, the ledger reports what the
 * transport really did — including the `error` and `attempts` a parked row
 * carries — and a resend goes out again for real. No fallback: the ledger's
 * whole value is that it never claims a delivery that did not happen.
 *
 * Identity is passed through untouched. The server prefers the session over the
 * `email`/`visitorId` claims, so a guest browser can ask for its own entries
 * and nothing else.
 */

/** Who the bell answers for. A guest browser claims an email or a visitor id. */
export type NotificationIdentity = http.NotificationIdentity;

export const notificationTransport = {

  // ------------------------------------------------------------------- BELL

  getInAppNotifications(
    params: NotificationIdentity = {},
  ): Promise<InAppNotification[]> {
    return http.getInAppNotifications(params);
  },

  markRead(id: string, params: NotificationIdentity = {}): Promise<InAppNotification> {
    return http.markInAppNotificationRead(id, params);
  },

  markAllRead(params: NotificationIdentity = {}): Promise<{ ok: true; count: number }> {
    return http.markAllInAppNotificationsRead(params);
  },

  // ---------------------------------------------------------------- ACCOUNT

  getPreferences(): Promise<NotificationPreferences> {
    return http.getMyNotificationPreferences();
  },

  updatePreferences(payload: UpdateNotificationPreferencesPayload): Promise<NotificationPreferences> {
    return http.updateMyNotificationPreferences(payload);
  },

  /** Everything addressed to this customer — signed-in rows plus guest-order rows. */
  getHistory(): Promise<OutboxMessage[]> {
    return http.getMyMessageHistory();
  },

  // ----------------------------------------------------------------- LEDGER

  getOutbox(params: OutboxQueryParams = {}): Promise<Paginated<OutboxMessage>> {
    return http.adminGetOutbox(params);
  },

  /** The whole filtered set, not one page — what the CSV export writes. */
  exportOutbox(params: OutboxQueryParams = {}): Promise<OutboxMessage[]> {
    return http.adminExportOutbox(params);
  },

  /** A resend is a NEW row; the first attempt keeps its own outcome. */
  resendOutbox(id: string): Promise<OutboxMessage> {
    return http.adminResendOutboxMessage(id);
  },

  getTemplates(): Promise<NotificationTemplate[]> {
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
    return http.adminUpdateNotificationTemplate(key, payload);
  },
};