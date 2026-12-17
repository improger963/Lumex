import { formatAmd, formatNumber } from './utils';

/**
 * Integer minor-unit money helpers (Backend V7/V8 convention).
 *
 * Every treasury, ledger and report amount coming from `/api/v1` is an integer
 * AMD minor unit (luma). The browser never re-derives a total — it only converts
 * for rendering, exactly once, at the edge of the UI. `null`/`undefined` means
 * "the books have no figure here" and renders as an explicit dash, never as 0֏
 * of invented money.
 */

export const MINOR_PER_MAJOR = 100;

/** True when the value is a finite integer the ledger could have produced. */
export function isMinor(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

/** Minor → major units. Non-numeric input becomes 0 so sums never go NaN. */
export function minorToMajor(minor: number | null | undefined): number {
  if (!isMinor(minor)) return 0;
  return minor / MINOR_PER_MAJOR;
}

/** Major → minor units for write payloads (rounded, never floored mid-entry). */
export function majorToMinor(major: number | string | null | undefined): number {
  const value = typeof major === 'string' ? Number(major.replace(/\s|\u00A0/g, '')) : major;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.round(value * MINOR_PER_MAJOR);
}

/**
 * Render a minor amount as dram. Luma are only shown when they exist, so the
 * dense ledger tables stay readable while an exact 12.500,75 is never truncated
 * into a wrong whole number.
 */
export function formatMinor(
  minor: number | null | undefined,
  opts: { empty?: string } = {},
): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) {
    return opts.empty ?? '—';
  }
  if (minor % MINOR_PER_MAJOR === 0) return formatAmd(minor / MINOR_PER_MAJOR);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / MINOR_PER_MAJOR);
  const luma = abs % MINOR_PER_MAJOR;
  return `${sign}${formatNumber(whole)}.${String(luma).padStart(2, '0')}֏`;
}

/** Same value as {@link formatMinor} but explicitly blank when the figure is 0. */
export function formatMinorOrDash(minor: number | null | undefined): string {
  if (isMinor(minor) && minor === 0) return '—';
  return formatMinor(minor);
}

/**
 * Percent of a denominator, guarded against 0/0. `null` means "not computable
 * from the ledger" so the UI shows a dash instead of a fabricated 0 %.
 */
export function ratioPercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return (numerator / denominator) * 100;
}

/** Server aggregates arrive as strings on some drivers; normalize once. */
export function asInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : 0;
  }
  return 0;
}
