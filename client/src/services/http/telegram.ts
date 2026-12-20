import type { OutboxMessage, Paginated } from '../types';
import { request } from './client';

/**
 * Telegram Business Notification Center over `/api/v1` (§5 admin interface).
 *
 * The server owns every fact here: integration status, the linked staff
 * accounts, the hy/ru copy and the delivery ledger. The client never guesses a
 * delivery state and never sees a credential — the status endpoint reports
 * whether credentials are PRESENT, never their values (§8).
 *
 * Delivery history and resend ride the EXISTING outbox endpoints with
 * `channel=telegram`: one ledger, one retry story, one honest `sent`/`failed`.
 */

const ADMIN = '/admin';

export type TelegramCategoryKey =
  | 'orders'
  | 'payments'
  | 'returns'
  | 'chat'
  | 'inventory'
  | 'procurement'
  | 'finance'
  | 'operations'
  | 'summary';

export type TelegramLocale = 'hy' | 'ru';

export interface TelegramEventTypeRow {
  key: string;
  category: TelegramCategoryKey;
  financial: boolean;
}

/**
 * The honest integration posture computed by the server (§ runtime config):
 * it never claims "connected" unless the webhook registration was observed.
 */
export type TelegramIntegrationState =
  | 'notConfigured'
  | 'invalidCredentials'
  | 'tokenValidated'
  | 'awaitingPublicHttpsUrl'
  | 'webhookRegistrationFailed'
  | 'connected'
  | 'disabled';

export type TelegramCredentialsSource = 'database' | 'environment' | 'none';

export type TelegramValidationStatus = 'valid' | 'invalid' | 'unvalidated';

export type TelegramWebhookStatus = 'none' | 'registered' | 'failed' | 'awaiting_url';

/**
 * The credential/webhook slice of the admin status. Safe metadata only — the
 * server never returns the token or the webhook secret (§ secure storage).
 */
export interface TelegramCredentialsStatus {
  credentialsPresent: boolean;
  live: boolean;
  enabled: boolean;
  botUsername: string;
  botName: string | null;
  botId: number | null;
  credentialsSource: TelegramCredentialsSource;
  validationStatus: TelegramValidationStatus;
  lastValidationError: string | null;
  validatedAt: string | null;
  webhookStatus: TelegramWebhookStatus;
  webhookUrl: string | null;
  webhookLastError: string | null;
  webhookVerifiedAt: string | null;
  publicUrlAvailable: boolean;
  state: TelegramIntegrationState;
}

export interface TelegramSettingsStatus extends TelegramCredentialsStatus {
  categories: Partial<Record<TelegramCategoryKey, boolean>>;
  summaryEnabled: boolean;
  summaryTime: string;
  categoryCatalog: TelegramCategoryKey[];
  eventTypes: TelegramEventTypeRow[];
}

export interface TelegramTemplateRow {
  key: string;
  category: TelegramCategoryKey;
  title: { hy: string; ru: string };
  body: { hy: string; ru: string };
  variables: string[];
  version: number;
  updatedBy: string | null;
  isDefault: boolean;
}

export interface TelegramBindingRow {
  id: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userStatus: string | null;
  chatIdHint: string;
  username: string | null;
  firstName: string | null;
  locale: TelegramLocale;
  status: 'active' | 'revoked';
  categories: Partial<Record<TelegramCategoryKey, boolean>>;
  summaryEnabled: boolean;
  linkedAt: string | null;
  lastInboundAt: string | null;
  revokedAt: string | null;
}

export interface TelegramLinkCode {
  code: string;
  expiresAt: string;
  botUsername: string;
}

export interface TelegramSettingsUpdatePayload {
  enabled?: boolean;
  categories?: Partial<Record<TelegramCategoryKey, boolean>>;
  summary_enabled?: boolean;
  summary_time?: string | null;
}

export interface TelegramTemplatePayload {
  title: { hy: string; ru: string };
  body: { hy: string; ru: string };
  expectedVersion?: number;
}

export interface TelegramMyPreferencesPayload {
  categories?: Partial<Record<TelegramCategoryKey, boolean>>;
  summary_enabled?: boolean;
  locale?: TelegramLocale;
}

// ------------------------------------------------------------- INSTALLATION

export function getTelegramSettings(): Promise<TelegramSettingsStatus> {
  return request<TelegramSettingsStatus>(`${ADMIN}/telegram/settings`);
}

export function updateTelegramSettings(
  payload: TelegramSettingsUpdatePayload,
): Promise<TelegramSettingsStatus> {
  return request<TelegramSettingsStatus>(`${ADMIN}/telegram/settings`, {
    method: 'PUT',
    body: payload,
  });
}

// -------------------------------------------------------------- CREDENTIALS

/**
 * Saves the bot token after a REAL getMe validation on the server: an invalid
 * token is refused and stored nowhere, and a working credential is never
 * swapped for an unverified one. The token travels once, in this request —
 * it is never returned by any endpoint (§ secure storage).
 */
export function saveTelegramCredentials(token: string): Promise<TelegramCredentialsStatus> {
  return request<TelegramCredentialsStatus>(`${ADMIN}/telegram/credentials`, {
    method: 'POST',
    body: { token },
  });
}

/** Re-runs getMe + getWebhookInfo against the STORED credentials. */
export function verifyTelegramCredentials(): Promise<TelegramCredentialsStatus> {
  return request<TelegramCredentialsStatus>(`${ADMIN}/telegram/verify`, { method: 'POST' });
}

/** Re-registers the webhook against the trusted public HTTPS URL. */
export function reconnectTelegramWebhook(): Promise<TelegramCredentialsStatus> {
  return request<TelegramCredentialsStatus>(`${ADMIN}/telegram/webhook/reconnect`, {
    method: 'POST',
  });
}

/**
 * Disconnect: removes the webhook, revokes every staff binding and locks the
 * env fallback OUT — a leftover TELEGRAM_BOT_TOKEN can never resurrect it.
 */
export function disconnectTelegramCredentials(): Promise<{ disconnected: boolean; revokedBindings: number }> {
  return request<{ disconnected: boolean; revokedBindings: number }>(`${ADMIN}/telegram/credentials`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------- TEMPLATES

export function getTelegramTemplates(): Promise<TelegramTemplateRow[]> {
  return request<TelegramTemplateRow[]>(`${ADMIN}/telegram/templates`);
}

/**
 * Saves staff-facing copy with the listing's `version` as the optimistic-lock
 * token: a stale editor answers 409 VERSION_CONFLICT and writes nothing.
 */
export function updateTelegramTemplate(
  key: string,
  payload: TelegramTemplatePayload,
): Promise<TelegramTemplateRow> {
  return request<TelegramTemplateRow>(
    `${ADMIN}/telegram/templates/${encodeURIComponent(key)}`,
    { method: 'PUT', body: payload },
  );
}

// ---------------------------------------------------------------- BINDINGS

export function getTelegramBindings(page = 1): Promise<Paginated<TelegramBindingRow>> {
  return request<Paginated<TelegramBindingRow>>(`${ADMIN}/telegram/bindings`, {
    query: { page, pageSize: 50 },
  });
}

export function revokeTelegramBinding(id: string): Promise<TelegramBindingRow> {
  return request<TelegramBindingRow>(`${ADMIN}/telegram/bindings/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * Issues a single-use linking code for the CALLER's own account. The plaintext
 * exists once — in this response — and is shown to the operator only; the
 * server stores its hash (§4).
 */
export function issueTelegramCode(): Promise<TelegramLinkCode> {
  return request<TelegramLinkCode>(`${ADMIN}/telegram/codes`, { method: 'POST' });
}

export function getMyTelegramBinding(): Promise<TelegramBindingRow | null> {
  return request<TelegramBindingRow | null>(`${ADMIN}/telegram/my-binding`);
}

export function updateMyTelegramBinding(
  payload: TelegramMyPreferencesPayload,
): Promise<TelegramBindingRow> {
  return request<TelegramBindingRow>(`${ADMIN}/telegram/my-binding`, {
    method: 'PUT',
    body: payload,
  });
}

/** Unlink the caller's OWN chat — the staff-side counterpart of /disconnect. */
export function revokeMyTelegramBinding(): Promise<TelegramBindingRow> {
  return request<TelegramBindingRow>(`${ADMIN}/telegram/my-binding`, {
    method: 'DELETE',
  });
}

/**
 * A REAL test message to the caller's own linked chat — an honest round trip
 * through the Bot API, never a simulated confirmation (§5).
 */
export function sendTelegramTest(): Promise<{ delivered: boolean; messageId: number | null }> {
  return request<{ delivered: boolean; messageId: number | null }>(`${ADMIN}/telegram/test`, {
    method: 'POST',
  });
}

// --------------------------------------------------------------- LEDGER

/** The telegram slice of the shared delivery ledger (§5 delivery history). */
export function getTelegramDeliveries(params: { page?: number; pageSize?: number } = {}): Promise<Paginated<OutboxMessage>> {
  return request<Paginated<OutboxMessage>>(`${ADMIN}/outbox`, {
    query: { channel: 'telegram', page: params.page ?? 1, pageSize: params.pageSize ?? 20 },
  });
}