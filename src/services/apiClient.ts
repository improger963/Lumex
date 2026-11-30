import * as mock from './mockApi';

/**
 * Thin API facade. Currently delegates to the IndexedDB-backed mockApi.
 * Can be swapped to a real fetch-based implementation without touching hooks or UI.
 */
export const api = { ...mock };
