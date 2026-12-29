import type { GetProductsParams } from '../services/types';

/**
 * Source of the automatic daily offer.
 *
 * Used by the homepage (when the administered offer is set to `auto`, or when a
 * manually chosen product no longer exists) and by the admin live preview, so
 * both always show the same product for the same moment.
 */
export const AUTO_OFFER_PARAMS: GetProductsParams = {
  page: 1,
  pageSize: 1,
  discounted: true,
  inStock: true,
  sort: 'featured',
  expanded: false,
};
