import type { PriceLabelPrintPreferences, PriceLabelTemplate, PriceLabelTemplatePayload } from './types';
import type { DesignerDoc } from './designer';
import type { StoreInfo } from './types';

/**
 * Thin, pure conversions between the three shapes the designer touches (§12).
 *
 * The server stores snake_case, the React Query layer hands back the camelCase
 * `PriceLabelTemplate` projection, and the canvas operates on a `DesignerDoc`. These
 * helpers are the only place those representations meet, so a save/rehydrate never
 * invents fields and never carries a frozen price — a template is geometry + field
 * references, nothing more (§6).
 */

/** Sensible default print settings when a template ships without any (§11). */
export const DEFAULT_PRINT_PREFERENCES: PriceLabelPrintPreferences = {
  mode: 'standard',
  paper: 'A4',
  marginMm: 4,
  gapMm: 2,
  landscape: false,
  blackWhite: false,
};

/** A saved template → an editable canvas document. */
export function docFromTemplate(t: PriceLabelTemplate): DesignerDoc {
  return {
    name: t.name,
    widthMm: t.widthMm,
    heightMm: t.heightMm,
    orientation: t.orientation,
    layout: t.layout ?? {},
    elements: t.elements ?? [],
    printPreferences: t.printPreferences ?? null,
  };
}

/** An editable canvas document → the create/update payload (snake_case boundary). */
export function payloadFromDoc(
  doc: DesignerDoc,
  opts: { expectedVersion?: number; isDefault?: boolean } = {},
): PriceLabelTemplatePayload {
  const payload: PriceLabelTemplatePayload = {
    name: doc.name,
    width_mm: doc.widthMm,
    height_mm: doc.heightMm,
    orientation: doc.orientation,
    layout: doc.layout,
    elements: doc.elements,
    print_preferences: doc.printPreferences,
  };
  if (opts.expectedVersion !== undefined) payload.expectedVersion = opts.expectedVersion;
  if (opts.isDefault !== undefined) payload.is_default = opts.isDefault;
  return payload;
}

/** The print surface always needs complete preferences, even for a bare template. */
export function resolvePrintPrefs(prefs: PriceLabelPrintPreferences | null | undefined): PriceLabelPrintPreferences {
  return { ...DEFAULT_PRINT_PREFERENCES, ...(prefs ?? {}) };
}

/**
 * Bind Store identity (§4/§12) from the authoritative Store Settings projection. The
 * backend deliberately omits store fields so Store Settings stays the single source;
 * the website falls back to the current origin (the production host the operator is on).
 */
export function storeInfoFromSettings(settings: {
  storeName?: { hy?: string; ru?: string } | null;
  contactPhone?: string | null;
  address?: { hy?: string; ru?: string } | null;
} | null | undefined, website: string): StoreInfo {
  const name = settings?.storeName;
  const addr = settings?.address;
  return {
    logoUrl: null,
    name: { hy: name?.hy ?? '', ru: name?.ru ?? '' },
    website,
    phone: settings?.contactPhone?.trim() ?? '',
    address: { hy: addr?.hy ?? '', ru: addr?.ru ?? '' },
  };
}
