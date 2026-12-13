import type { GetProductsParams, ProductRailBlock } from '../services/types';

/**
 * Single merchandising translation layer.
 *
 * A storefront rail may only claim what its data can substantiate. This module
 * owns that decision: it turns a rail intent into the query (or id list) that
 * serves it, and it declares which claim the resulting label is allowed to
 * make. Nothing else in the app should branch on `ProductRailBlock.source`.
 *
 * Vocabulary:
 *  - `curated`     an editor picked these exact products -> editorial claim.
 *  - `new`         ordered by arrival date -> descriptive claim.
 *  - `discounted`  ordered by live discount depth -> descriptive claim.
 *  - `bestsellers` ordered by units sold in real orders -> observed claim.
 *
 * A source that needs observed demand but has none is not silently re-labelled:
 * `planRail` marks it hidden so the surface disappears instead of advertising a
 * popularity it cannot prove.
 */

export type MerchandisingSource = 'curated' | 'new' | 'discounted' | 'bestsellers';

/**
 * What the rail's label asserts about the products.
 *  - `observed`     derived from verified orders (e.g. units sold).
 *  - `descriptive`  a plain ordering fact (newest, deepest discount).
 *  - `editorial`    a human selection, never a popularity claim.
 */
export type MerchandisingClaim = 'observed' | 'descriptive' | 'editorial';

export type MerchandisingSourceMeta = {
  /** Fallback i18n key when the CMS title is empty. */
  labelKey: string;
  claim: MerchandisingClaim;
  /** i18n key for the provenance chip, or null when the label speaks for itself. */
  badgeKey: string | null;
  /** Catalog destination for "view all". */
  href: string;
};

export const MERCHANDISING_SOURCES: Record<MerchandisingSource, MerchandisingSourceMeta> = {
  curated: {
    labelKey: 'home.featured.title',
    claim: 'editorial',
    badgeKey: 'home.featured.badgeCurated',
    href: '/catalog',
  },
  new: {
    labelKey: 'home.featured.tabNew',
    claim: 'descriptive',
    badgeKey: null,
    href: '/catalog?sort=new',
  },
  discounted: {
    labelKey: 'home.featured.tabDiscounts',
    claim: 'descriptive',
    badgeKey: null,
    href: '/catalog?discounted=true',
  },
  bestsellers: {
    labelKey: 'home.featured.tabPopular',
    claim: 'observed',
    badgeKey: 'home.featured.badgeObserved',
    // The catalog has no verified best-seller sort yet, so "view all" must not
    // promise one. It opens the full catalog instead.
    href: '/catalog',
  },
};

/** CMS rail vocabulary -> engine vocabulary. */
export function merchandisingSourceFor(
  rail: Pick<ProductRailBlock, 'source'>,
): MerchandisingSource {
  switch (rail.source) {
    case 'manual':
      return 'curated';
    case 'popular':
      return 'bestsellers';
    case 'discounted':
      return 'discounted';
    case 'new':
    default:
      return 'new';
  }
}

export type RailPlanOptions = {
  /**
   * True when the best-seller feed has verified sales behind it. Only consulted
   * for the `bestsellers` source; every other source ignores it.
   */
  hasObservedSales?: boolean;
};

export type RailPlan = {
  source: MerchandisingSource;
  claim: MerchandisingClaim;
  /** i18n key used when the CMS title is empty or its claim is unsupported. */
  labelKey: string;
  badgeKey: string | null;
  href: string;
  /** True when the CMS title must be ignored because it asserts an unsupported claim. */
  titleOverridden: boolean;
  /** Curated rails only: the exact product ids to render. */
  ids: string[] | null;
  /** Feed rails only: the query to run. */
  params: GetProductsParams | null;
  /** True when a required signal is missing, so the rail must not render. */
  hide: boolean;
};

const RAIL_PAGE_SIZE = 8;

/**
 * Resolves one rail into everything the surface needs to render it honestly.
 *
 * `titleOverridden` is the safety valve: an editor may type "Popular" into a
 * best-seller rail, but when no order data exists the label falls back to a
 * descriptive one instead of publishing the claim.
 */
export function planRail(
  rail: ProductRailBlock,
  options: RailPlanOptions = {},
): RailPlan {
  const source = merchandisingSourceFor(rail);
  const meta = MERCHANDISING_SOURCES[source];

  if (source === 'curated') {
    const ids = (rail.productIds ?? []).filter(Boolean);
    return {
      source,
      claim: meta.claim,
      labelKey: meta.labelKey,
      badgeKey: meta.badgeKey,
      href: meta.href,
      titleOverridden: false,
      ids,
      params: null,
      hide: ids.length === 0,
    };
  }

  const base = {
    source,
    claim: meta.claim,
    labelKey: meta.labelKey,
    badgeKey: meta.badgeKey,
    href: meta.href,
    ids: null,
    params: null,
  } satisfies Omit<RailPlan, 'hide' | 'titleOverridden'>;

  if (source === 'bestsellers') {
    if (options.hasObservedSales === false) {
      // No verified sales: drop the surface rather than relabel a discount sort
      // as popularity. The other rails still cover the same catalog.
      return { ...base, titleOverridden: true, hide: true };
    }
    return { ...base, titleOverridden: false, hide: false };
  }

  const params: GetProductsParams =
    source === 'discounted'
      ? { page: 1, pageSize: RAIL_PAGE_SIZE, sort: 'featured', discounted: true }
      : { page: 1, pageSize: RAIL_PAGE_SIZE, sort: 'new' };

  return { ...base, params, titleOverridden: false, hide: false };
}
