import * as crm from './crm';
import type {
  BackendCrmCustomerOption,
  BackendCustomerFollowup,
  BackendCustomerNote,
  BackendCustomerProfile,
  BackendCustomerTag,
} from './crm';
import type { Paginated, Query } from './inventory';

/**
 * HTTP transport for the V8.3.2 CRM surface (§3) — customer directory, notes,
 * tags, follow-ups and profile classification. Backend-native like the money
 * domain: a transport failure is never swallowed or substituted.
 *
 * Phase 03 §6 — the finance half of this transport (treasury, reports, debt
 * ledgers) retired together with the accounting console.
 */

export const crmTransport = {

  // ---- Customer directory (§3 picker source) --------------------------------
  listCustomers(query: { q?: string } = {}): Promise<{ items: BackendCrmCustomerOption[] }> {
    return crm.listCustomers(query);
  },

  // ---- Notes (§3) ----------------------------------------------------------
  listNotes(customerId: number, query: Query = {}): Promise<Paginated<BackendCustomerNote>> {
    return crm.listNotes(customerId, query);
  },
  createNote(customerId: number, payload: Parameters<typeof crm.createNote>[1]): Promise<BackendCustomerNote> {
    return crm.createNote(customerId, payload);
  },
  pinNote(customerId: number, noteId: number): Promise<BackendCustomerNote> {
    return crm.pinNote(customerId, noteId);
  },
  deleteNote(customerId: number, noteId: number): Promise<void> {
    return crm.deleteNote(customerId, noteId);
  },

  // ---- Tags (§3) -----------------------------------------------------------
  listTags(): Promise<{ items: BackendCustomerTag[]; total: number }> {
    return crm.listTags();
  },
  listCustomerTags(customerId: number): Promise<{ items: BackendCustomerTag[]; total: number }> {
    return crm.listCustomerTags(customerId);
  },
  createTag(payload: Parameters<typeof crm.createTag>[0]): Promise<BackendCustomerTag> {
    return crm.createTag(payload);
  },
  assignTag(customerId: number, tagId: number): Promise<BackendCustomerTag> {
    return crm.assignTag(customerId, tagId);
  },
  detachTag(customerId: number, tagId: number): Promise<void> {
    return crm.detachTag(customerId, tagId);
  },

  // ---- Follow-ups (§3) -----------------------------------------------------
  listFollowups(query: Parameters<typeof crm.listFollowups>[0] = {}): Promise<Paginated<BackendCustomerFollowup>> {
    return crm.listFollowups(query);
  },
  createFollowup(payload: Parameters<typeof crm.createFollowup>[0]): Promise<BackendCustomerFollowup> {
    return crm.createFollowup(payload);
  },
  updateFollowup(id: number, payload: Parameters<typeof crm.updateFollowup>[1]): Promise<BackendCustomerFollowup> {
    return crm.updateFollowup(id, payload);
  },
  deleteFollowup(id: number): Promise<void> {
    return crm.deleteFollowup(id);
  },

  // ---- Profile classification (§3) ----------------------------------------
  getProfile(customerId: number): Promise<BackendCustomerProfile> {
    return crm.getProfile(customerId);
  },
  updateProfile(customerId: number, payload: Parameters<typeof crm.updateProfile>[1]): Promise<BackendCustomerProfile> {
    return crm.updateProfile(customerId, payload);
  },
};
