import { ApiError } from '../services/types';

/**
 * Shared mapping of the catalog uniqueness/conflict error contract (BUG-001).
 *
 * The server now refuses a taken identifier with a STABLE machine code plus a
 * `details` envelope (`{ field, value, conflict: { id, archived, name?, slug?, … } }`)
 * instead of a generic `CONFLICT`. Every slug-based console — brands, categories,
 * products, attributes — reads that envelope through this one mapper so:
 *   • the message lands under the exact field the operator got wrong,
 *   • an archived owner is surfaced as restorable rather than an opaque "taken",
 *   • the copy comes from the i18n dictionary (hy/ru), never a hardcoded string.
 *
 * Codes are the backend contract; adding a new one here is all the UI needs.
 */
export type CatalogConflict = {
  /** Which form field to flag; null means "not a field-level conflict". */
  field: 'slug' | 'sku' | 'code' | 'name' | null;
  /** i18n key for the inline message under the field. */
  messageKey: string;
  /** The row already owns the identifier and is soft-deleted → offer restore. */
  archived: boolean;
  /** Id of the conflicting (archived) record, when the server revealed it. */
  conflictId: string | null;
  /** Name/slug label of the conflicting record, for the restore prompt. */
  conflictName: string | null;
};

const FIELD_BY_CODE: Record<string, CatalogConflict['field']> = {
  SLUG_TAKEN: 'slug',
  CATEGORY_SLUG_TAKEN: 'slug',
  BRAND_NAME_TAKEN: 'name',
  SKU_TAKEN: 'sku',
  ATTRIBUTE_CODE_TAKEN: 'code',
};

const MESSAGE_BY_CODE: Record<string, string> = {
  SLUG_TAKEN: 'admin.catalog.conflicts.slugTaken',
  CATEGORY_SLUG_TAKEN: 'admin.catalog.conflicts.slugTaken',
  BRAND_NAME_TAKEN: 'admin.catalog.conflicts.nameTaken',
  SKU_TAKEN: 'admin.catalog.conflicts.skuTaken',
  ATTRIBUTE_CODE_TAKEN: 'admin.catalog.conflicts.codeTaken',
};

function asString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** True when the error is one of the catalog identifier conflicts. */
export function isCatalogConflict(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 409 && err.code in FIELD_BY_CODE;
}

/**
 * Turns a 409 identifier ApiError into a field-targeted, locale-keyed conflict
 * descriptor. Returns null for anything that is not a recognized conflict so the
 * caller can fall back to its generic error toast.
 */
export function mapCatalogConflict(err: unknown): CatalogConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;

  const field = FIELD_BY_CODE[err.code];
  if (!field) return null;

  const details = (err.details ?? {}) as Record<string, unknown>;
  const conflict = (details.conflict ?? {}) as Record<string, unknown>;

  return {
    field,
    messageKey: MESSAGE_BY_CODE[err.code],
    archived: conflict.archived === true,
    conflictId: asString(conflict.id),
    conflictName: asString(conflict.name) ?? asString(conflict.slug) ?? asString(conflict.sku) ?? asString(conflict.code),
  };
}
