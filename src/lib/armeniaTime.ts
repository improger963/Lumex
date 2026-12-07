/**
 * Campaign scheduling helpers pinned to Asia/Yerevan.
 *
 * Armenia has observed a fixed UTC+4 offset with no daylight saving since 2012,
 * so a constant offset is exact (and avoids depending on the host machine's
 * timezone database — a browser in another country must still show/edit the
 * administrator's local wall-clock time).
 *
 * Stored values are always ISO-8601 UTC strings (matching every other content
 * timestamp); conversions happen only at the `<input type="datetime-local">`
 * boundary.
 */

export const YEREVAN_UTC_OFFSET_MINUTES = 4 * 60;

const OFFSET_MS = YEREVAN_UTC_OFFSET_MINUTES * 60 * 1000;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** `datetime-local` value (YYYY-MM-DDTHH:mm) for an instant, Yerevan wall time. */
export function toYerevanInputValue(iso: string | undefined): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const shifted = new Date(ms + OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** ISO-8601 UTC string for a Yerevan wall-clock `datetime-local` value. */
export function fromYerevanInputValue(local: string): string | undefined {
  const trimmed = local.trim();
  if (!trimmed) return undefined;
  const [datePart, timePart = '00:00'] = trimmed.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, minutes] = timePart.split(':').map(Number);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes)
  ) {
    return undefined;
  }
  const utcMs = Date.UTC(year, month - 1, day, hours, minutes) - OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/** One-line Yerevan rendering for lists and previews. */
export function formatYerevan(iso: string | undefined): string {
  const local = toYerevanInputValue(iso);
  if (!local) return '';
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`;
}

/**
 * Validation for an optional campaign window. Returns an i18n-free error code
 * so callers can translate it.
 */
export function validateWindow(
  startsAt: string | undefined,
  endsAt: string | undefined,
): 'invalid_start' | 'invalid_end' | 'end_before_start' | null {
  const start = startsAt ? new Date(startsAt).getTime() : null;
  const end = endsAt ? new Date(endsAt).getTime() : null;
  if (start !== null && !Number.isFinite(start)) return 'invalid_start';
  if (end !== null && !Number.isFinite(end)) return 'invalid_end';
  if (start !== null && end !== null && end <= start) return 'end_before_start';
  return null;
}
