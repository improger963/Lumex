import { request } from './client';
import type { AuditLogEntry, Paginated } from '../types';

/**
 * Security audit trail transport (V10 §6) — the admin console's read-only
 * window onto the server's immutable audit log (identity §16).
 *
 * The server row (AuditLogResource) is projected onto the storefront's
 * AuditLogEntry contract:
 *   - `actorName` is the recorded actor email; rows without an actor (system
 *     events) report `system` rather than inventing a person.
 *   - `actorRole` is intentionally omitted: the log stores no role snapshot
 *     and projecting the actor's *current* role onto a historical event would
 *     misrepresent it. The UI renders the badge empty in that case.
 *   - `summary` is the recorded metadata as compact JSON (what actually
 *     changed); when a row carries no metadata the event name is used.
 *
 * Filters map onto the server query: the console's entity-type dropdown goes
 * to `targetType`, its search box to `search` (event / target / actor email).
 */

type ServerAuditRow = {
  id: string;
  occurredAt: string | null;
  event: string;
  actorId: string | null;
  actorEmail: string | null;
  targetUserId: string | null;
  targetType: string | null;
  targetId: string | number | null;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
};

type ServerAuditPage = {
  items: ServerAuditRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  events: string[];
};

export type AuditLogQuery = {
  entityType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
};

function toEntry(row: ServerAuditRow): AuditLogEntry {
  const metadata =
    row.metadata !== null && Object.keys(row.metadata).length > 0
      ? JSON.stringify(row.metadata)
      : row.event;

  return {
    id: row.id,
    actorId: row.actorId ?? '',
    actorName: row.actorEmail ?? 'system',
    action: row.event,
    entityType: row.targetType ?? 'system',
    entityId: row.targetId !== null && row.targetId !== undefined ? String(row.targetId) : '',
    summary: metadata,
    createdAt: row.occurredAt ?? '',
  };
}

export async function fetchAuditLogs(
  params: AuditLogQuery = {},
): Promise<Paginated<AuditLogEntry>> {
  const res = await request<ServerAuditPage>('/admin/audit-logs', {
    query: {
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 25,
      targetType: params.entityType,
      search: params.search,
    },
  });

  return {
    items: res.items.map(toEntry),
    page: res.page,
    pageSize: res.pageSize,
    total: res.total,
    totalPages: res.totalPages,
  };
}