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
 * Identity is not passed at all (audit F08): the server resolves the bell's
 * caller from the session and the encrypted guest cookie it issued itself. A
 * caller-supplied email or visitor id is an identifier, not a credential, and
 * is never sent.
 */

export const notificationTransport = {

  // ------------------------------------------------------------------- BELL

  getInAppNotifications(): Promise<InAppNotification[]> {
    return http.getInAppNotifications();
  },

  markRead(id: string): Promise<InAppNotification> {
    return http.markInAppNotificationRead(id);
  },

  markAllRead(): Promise<{ ok: true; count: number }> {
    return http.markAllInAppNotificationsRead();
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