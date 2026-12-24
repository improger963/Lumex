import * as crm from './crm';
import type {
  BackendCrmCustomerOption,
  BackendCustomerNote,
} from './crm';
import type { Paginated, Query } from './inventory';

/**
 * HTTP transport for the CRM surface — the simplified customer directory,
 * picker and notes. Backend-native like the money domain: a transport failure
 * is never swallowed or substituted.
 *
 * Phase 04 §2 — tags, follow-ups and profile classification retired with the
 * advanced CRM; Phase 03 §6 retired the finance half (treasury, reports, debt
 * ledgers) with the accounting console.
 */

export const crmTransport = {

  // ---- Customer directory (picker source) ----------------------------------
  listCustomers(query: { q?: string } = {}): Promise<{ items: BackendCrmCustomerOption[] }> {
    return crm.listCustomers(query);
  },

  // ---- Notes ----------------------------------------------------------------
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
};