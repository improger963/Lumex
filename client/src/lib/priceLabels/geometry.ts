import type { LabelOrientation } from './types';

/**
 * Millimetre geometry — the single physical unit of the designer (§2/§3).
 *
 * The canvas is authored, stored and printed in millimetres. Pixels exist only as a
 * screen projection at a given zoom: `1mm` maps to `MM_TO_PX` CSS pixels at 100%,
 * derived from the standard 96dpi CSS reference so on-screen preview matches a real
 * ruler within rounding, and the print surface ignores this entirely and emits mm in
 * CSS so a printed sticker is exact. Zoom scales the projection only; it can never
 * change a stored dimension, which is why preview and PDF geometry stay identical.
 */

export const MM_TO_PX = 96 / 25.4; // ≈ 3.7795 CSS px per millimetre at 100% zoom.

export const MIN_LABEL_MM = 5;
export const MAX_LABEL_MM = 1000;

export function mmToPx(mm: number, zoom = 1): number {
  return mm * MM_TO_PX * zoom;
}

export function pxToMm(px: number, zoom = 1): number {
  return zoom > 0 ? px / MM_TO_PX / zoom : 0;
}

/** Round to a tenth of a millimetre — finer is below thermal-print resolution. */
export function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface DimensionPreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  custom?: boolean;
}

/** Ready-made label sizes (§3) plus the common A-series; all freely editable. */
export const DIMENSION_PRESETS: readonly DimensionPreset[] = [
  { id: '40x25', label: '40 × 25 mm', widthMm: 40, heightMm: 25 },
  { id: '50x30', label: '50 × 30 mm', widthMm: 50, heightMm: 30 },
  { id: '60x40', label: '60 × 40 mm', widthMm: 60, heightMm: 40 },
  { id: '70x50', label: '70 × 50 mm', widthMm: 70, heightMm: 50 },
  { id: '90x50', label: '90 × 50 mm', widthMm: 90, heightMm: 50 },
  { id: '100x150', label: '100 × 150 mm', widthMm: 100, heightMm: 150 },
  { id: 'a7', label: 'A7 · 74 × 105 mm', widthMm: 74, heightMm: 105 },
  { id: 'a6', label: 'A6 · 105 × 148 mm', widthMm: 105, heightMm: 148 },
  { id: 'a5', label: 'A5 · 148 × 210 mm', widthMm: 148, heightMm: 210 },
  { id: 'a4', label: 'A4 · 210 × 297 mm', widthMm: 210, heightMm: 297 },
  { id: 'custom', label: 'Custom', widthMm: 60, heightMm: 40, custom: true },
];

/**
 * Physical paper formats for standard-mode printing (§11). Thermal mode prints the
 * label itself as the page, so it has no paper entry here.
 */
export interface PaperFormat {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const PAPER_FORMATS: readonly PaperFormat[] = [
  { id: 'A3', label: 'A3 · 297 × 420 mm', widthMm: 297, heightMm: 420 },
  { id: 'A4', label: 'A4 · 210 × 297 mm', widthMm: 210, heightMm: 297 },
  { id: 'A5', label: 'A5 · 148 × 210 mm', widthMm: 148, heightMm: 210 },
  { id: 'A6', label: 'A6 · 105 × 148 mm', widthMm: 105, heightMm: 148 },
];

/**
 * Effective canvas size after applying orientation. A portrait author keeps W×H; a
 * landscape author swaps them so the same geometry prints rotated without editing
 * every element. Storage always keeps the unrotated width_mm/height_mm and the
 * orientation flag (§12).
 */
export function orientedSize(
  widthMm: number,
  heightMm: number,
  orientation: LabelOrientation,
): { w: number; h: number } {
  return orientation === 'landscape' ? { w: heightMm, h: widthMm } : { w: widthMm, h: heightMm };
}

/** Auto grid/column layout for standard sheets: how many labels fit per axis. */
export function fitCells(
  paperW: number,
  paperH: number,
  labelW: number,
  labelH: number,
  margin: number,
  gap: number,
): { cols: number; rows: number; perSheet: number } {
  const usableW = Math.max(0, paperW - margin * 2);
  const usableH = Math.max(0, paperH - margin * 2);
  const cols = labelW > 0 ? Math.max(0, Math.floor((usableW + gap) / (labelW + gap))) : 0;
  const rows = labelH > 0 ? Math.max(0, Math.floor((usableH + gap) / (labelH + gap))) : 0;
  return { cols, rows, perSheet: cols * rows };
}
