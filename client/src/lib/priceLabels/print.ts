import type { PriceLabelPrintPreferences } from './types';
import { fitCells, orientedSize, PAPER_FORMATS } from './geometry';
import type { DesignerDoc } from './designer';

/**
 * Print pagination math (§11) — deliberately pure and shared.
 *
 * The preview and the actual print output are built from the SAME list of page
 * descriptors, so what the operator sees is exactly what comes off the printer (or the
 * "Save as PDF" stream, which is the same engine). Physical sizes are millimetres; the
 * print stylesheet turns each page into a matching `@page` box so no scaling is applied
 * and the geometry stays true to the authored template.
 */

export interface PrintUnit {
  doc: DesignerDoc;
  /** Index into the caller's resolved-data list; the renderer binds the real row. */
  jobIndex: number;
  locale: 'hy' | 'ru';
}

export interface PageDescriptor {
  widthMm: number;
  heightMm: number;
  cells: Array<{ unit: PrintUnit; x: number; y: number }>;
  /** Per-label size on this page (thermal and standard share this). */
  labelW: number;
  labelH: number;
  blackWhite: boolean;
  cutGuides: boolean;
}

export function paperSize(print: PriceLabelPrintPreferences, labelW: number, labelH: number): { w: number; h: number } {
  if (print.mode === 'thermal') {
    // Thermal prints the label itself as the page — exact mm, zero margins (§11).
    return { w: Math.max(labelW + (print.offsetXmm ?? 0), 1), h: Math.max(labelH + (print.offsetYmm ?? 0), 1) };
  }
  if (print.paper === 'custom') {
    const w = print.customWidthMm ?? 210;
    const h = print.customHeightMm ?? 297;
    return print.landscape ? { w: h, h: w } : { w, h };
  }
  const preset = PAPER_FORMATS.find((p) => p.id === print.paper) ?? PAPER_FORMATS[1];
  return print.landscape ? { w: preset.heightMm, h: preset.widthMm } : { w: preset.widthMm, h: preset.heightMm };
}

/**
 * Lay units out into pages. Standard mode flows labels into an auto grid with margins
 * and gaps and paginates; thermal mode emits one precisely-sized page per label.
 */
export function buildPages(units: PrintUnit[], print: PriceLabelPrintPreferences): PageDescriptor[] {
  if (units.length === 0) return [];
  const doc = units[0].doc;
  const { w: labelW, h: labelH } = orientedSize(doc.widthMm, doc.heightMm, doc.orientation);
  const blackWhite = Boolean(print.blackWhite);
  const cutGuides = Boolean(doc.layout.showCutGuides) && print.mode === 'standard';

  if (print.mode === 'thermal') {
    const page = paperSize(print, labelW, labelH);
    return units.map((unit) => ({
      widthMm: page.w,
      heightMm: page.h,
      labelW,
      labelH,
      blackWhite,
      cutGuides: false,
      cells: [{ unit, x: print.offsetXmm ?? 0, y: print.offsetYmm ?? 0 }],
    }));
  }

  const paper = paperSize(print, labelW, labelH);
  const margin = print.marginMm ?? 4;
  const gap = print.gapMm ?? 2;
  const { cols, rows, perSheet } = fitCells(paper.w, paper.h, labelW, labelH, margin, gap);
  const perPage = perSheet > 0 ? perSheet : 1;
  const pages: PageDescriptor[] = [];

  for (let i = 0; i < units.length; i += perPage) {
    const slice = units.slice(i, i + perPage);
    const cells = slice.map((unit, j) => {
      const slot = j; // position within this sheet
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      return { unit, x: margin + col * (labelW + gap), y: margin + row * (labelH + gap) };
    });
    pages.push({ widthMm: paper.w, heightMm: paper.h, labelW, labelH, blackWhite, cutGuides, cells });
  }
  // Guard against a 0-cell first page when the label is larger than the sheet: at
  // least place a single overflowing label so nothing silently vanishes.
  if (pages.length > 0 && cols === 0) {
    const single: PageDescriptor = { widthMm: paper.w, heightMm: paper.h, labelW, labelH, blackWhite, cutGuides, cells: [] };
    units.forEach((unit) => single.cells.push({ unit, x: margin, y: margin }));
    return [single];
  }
  void rows;
  return pages;
}
