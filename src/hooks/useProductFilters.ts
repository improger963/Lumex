import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { DeliverySpeedFilter, ProductSort } from '../services/types';

export type CatalogPageSize = 12 | 24 | 48;

export type ProductFiltersState = {
  categories: string[];
  brands: string[];
  specKeys: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock: boolean;
  discounted: boolean;
  deliverySpeed: DeliverySpeedFilter;
  pickupToday: boolean;
  freeShipping: boolean;
  onOrder: boolean;
  region: string;
  q: string;
  sort: ProductSort;
  page: number;
  pageSize: CatalogPageSize;
};

export type UseProductFiltersOptions = {
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
};

const VALID_SORTS: readonly ProductSort[] = [
  'new',
  'featured',
  'relevance',
  'price_asc',
  'price_desc',
  'name',
  'delivery_asc',
];

const VALID_DELIVERY_SPEEDS: readonly DeliverySpeedFilter[] = [
  'today',
  'tomorrow',
  'upto3',
  'upto7',
  'any',
];

export const DEFAULT_DELIVERY_REGION = 'yerevan';

const VALID_PAGE_SIZES: readonly CatalogPageSize[] = [12, 24, 48];

function parseSlugList(searchParams: URLSearchParams, key: string): string[] {
  const allValues = searchParams.getAll(key);
  const parsed = allValues
    .flatMap((entry) => entry.split(','))
    .map((item) => item.trim())
    .filter(Boolean);
  return Array.from(new Set(parsed));
}

function parseSpecList(searchParams: URLSearchParams): string[] {
  const allValues = searchParams.getAll('spec');
  const parsed = allValues
    .map((item) => item.trim())
    .filter((item) => item.includes('::'));
  return Array.from(new Set(parsed));
}

function parseOptionalNumber(raw: string | null): number | undefined {
  if (!raw || raw.trim() === '') return undefined;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

export function useProductFilters(options: UseProductFiltersOptions = {}) {
  const { lockedCategorySlug, lockedBrandSlug } = options;
  const [searchParams, setSearchParams] = useSearchParams();

  const filters: ProductFiltersState = useMemo(() => {
    const rawSort = searchParams.get('sort') as ProductSort | null;
    const sort: ProductSort =
      rawSort && VALID_SORTS.includes(rawSort) ? rawSort : 'new';

    const rawPage = Number(searchParams.get('page') ?? '1');
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

    const rawPageSize = Number(searchParams.get('pageSize') ?? '24') as CatalogPageSize;
    const pageSize: CatalogPageSize = VALID_PAGE_SIZES.includes(rawPageSize)
      ? rawPageSize
      : 24;

    const urlCategories = parseSlugList(searchParams, 'category');
    const categories = lockedCategorySlug
      ? [lockedCategorySlug]
      : urlCategories;

    const urlBrands = parseSlugList(searchParams, 'brand');
    const brands = lockedBrandSlug ? [lockedBrandSlug] : urlBrands;

    const specKeys = parseSpecList(searchParams);

    const minPrice = parseOptionalNumber(searchParams.get('minPrice'));
    const maxPrice = parseOptionalNumber(searchParams.get('maxPrice'));
    const inStockRaw = searchParams.get('inStock');
    const inStock = inStockRaw === 'true' || inStockRaw === '1';
    const discountedRaw = searchParams.get('discounted');
    const discounted = discountedRaw === 'true' || discountedRaw === '1';
    const rawSpeed = searchParams.get('delivery') as DeliverySpeedFilter | null;
    const deliverySpeed: DeliverySpeedFilter =
      rawSpeed && VALID_DELIVERY_SPEEDS.includes(rawSpeed) ? rawSpeed : 'any';
    const pickupToday = searchParams.get('pickupToday') === '1';
    const freeShipping = searchParams.get('freeShipping') === '1';
    const onOrder = searchParams.get('onOrder') === '1';
    const region = searchParams.get('region')?.trim() || DEFAULT_DELIVERY_REGION;
    const q = searchParams.get('q') ?? '';

    return {
      categories,
      brands,
      specKeys,
      minPrice,
      maxPrice,
      inStock,
      discounted,
      deliverySpeed,
      pickupToday,
      freeShipping,
      onOrder,
      region,
      q,
      sort,
      page,
      pageSize,
    };
  }, [searchParams, lockedCategorySlug, lockedBrandSlug]);

  const updateParams = useCallback(
    (updater: (next: URLSearchParams) => void, resetPage = true) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        updater(next);
        if (resetPage) {
          next.delete('page');
        }
        return next;
      });
    },
    [setSearchParams],
  );

  const toggleCategory = useCallback(
    (slug: string) => {
      if (lockedCategorySlug) return;
      updateParams((next) => {
        const current = parseSlugList(next, 'category');
        const exists = current.includes(slug);
        const updated = exists
          ? current.filter((item) => item !== slug)
          : [...current, slug];
        next.delete('category');
        if (updated.length > 0) {
          next.set('category', updated.join(','));
        }
      });
    },
    [lockedCategorySlug, updateParams],
  );

  const toggleBrand = useCallback(
    (slug: string) => {
      if (lockedBrandSlug) return;
      updateParams((next) => {
        const current = parseSlugList(next, 'brand');
        const exists = current.includes(slug);
        const updated = exists
          ? current.filter((item) => item !== slug)
          : [...current, slug];
        next.delete('brand');
        if (updated.length > 0) {
          next.set('brand', updated.join(','));
        }
      });
    },
    [lockedBrandSlug, updateParams],
  );

  const toggleSpecKey = useCallback(
    (specKey: string) => {
      updateParams((next) => {
        const current = parseSpecList(next);
        const exists = current.includes(specKey);
        const updated = exists
          ? current.filter((item) => item !== specKey)
          : [...current, specKey];
        next.delete('spec');
        for (const item of updated) {
          next.append('spec', item);
        }
      });
    },
    [updateParams],
  );

  const setPriceRange = useCallback(
    (min?: number, max?: number) => {
      updateParams((next) => {
        if (typeof min === 'number' && Number.isFinite(min) && min >= 0) {
          next.set('minPrice', String(Math.round(min)));
        } else {
          next.delete('minPrice');
        }
        if (typeof max === 'number' && Number.isFinite(max) && max >= 0) {
          next.set('maxPrice', String(Math.round(max)));
        } else {
          next.delete('maxPrice');
        }
      });
    },
    [updateParams],
  );

  const setInStock = useCallback(
    (value: boolean) => {
      updateParams((next) => {
        if (value) {
          next.set('inStock', 'true');
        } else {
          next.delete('inStock');
        }
      });
    },
    [updateParams],
  );

  const setDiscounted = useCallback(
    (value: boolean) => {
      updateParams((next) => {
        if (value) {
          next.set('discounted', 'true');
        } else {
          next.delete('discounted');
        }
      });
    },
    [updateParams],
  );

  const setSort = useCallback(
    (sort: ProductSort) => {
      updateParams((next) => {
        if (sort === 'new') {
          next.delete('sort');
        } else {
          next.set('sort', sort);
        }
      });
    },
    [updateParams],
  );

  const setDeliverySpeed = useCallback(
    (speed: DeliverySpeedFilter) => {
      updateParams((next) => {
        if (speed === 'any') {
          next.delete('delivery');
        } else {
          next.set('delivery', speed);
        }
      });
    },
    [updateParams],
  );

  const setDeliveryFlag = useCallback(
    (key: 'pickupToday' | 'freeShipping' | 'onOrder', value: boolean) => {
      updateParams((next) => {
        if (value) {
          next.set(key, '1');
        } else {
          next.delete(key);
        }
      });
    },
    [updateParams],
  );

  const setDeliveryRegion = useCallback(
    (region: string) => {
      updateParams((next) => {
        const trimmed = region.trim();
        if (!trimmed || trimmed === DEFAULT_DELIVERY_REGION) {
          next.delete('region');
        } else {
          next.set('region', trimmed);
        }
      });
    },
    [updateParams],
  );

  const setQuery = useCallback(
    (q: string) => {
      updateParams((next) => {
        const trimmed = q.trim();
        if (trimmed) {
          next.set('q', trimmed);
        } else {
          next.delete('q');
        }
      });
    },
    [updateParams],
  );

  const setPage = useCallback(
    (page: number) => {
      updateParams((next) => {
        if (page <= 1) {
          next.delete('page');
        } else {
          next.set('page', String(page));
        }
      }, false);
    },
    [updateParams],
  );

  const setPageSize = useCallback(
    (pageSize: CatalogPageSize) => {
      updateParams((next) => {
        if (pageSize === 24) {
          next.delete('pageSize');
        } else {
          next.set('pageSize', String(pageSize));
        }
      });
    },
    [updateParams],
  );

  const removeFilter = useCallback(
    (
      type:
        | 'q'
        | 'category'
        | 'brand'
        | 'spec'
        | 'minPrice'
        | 'maxPrice'
        | 'inStock'
        | 'discounted'
        | 'delivery'
        | 'pickupToday'
        | 'freeShipping'
        | 'onOrder'
        | 'region',
      slug?: string,
    ) => {
      if (type === 'q') {
        updateParams((next) => next.delete('q'));
        return;
      }
      if (type === 'delivery' || type === 'region') {
        updateParams((next) => next.delete(type));
        return;
      }
      if (type === 'pickupToday' || type === 'freeShipping' || type === 'onOrder') {
        setDeliveryFlag(type, false);
        return;
      }
      if (type === 'category') {
        if (lockedCategorySlug) return;
        if (slug) {
          toggleCategory(slug);
        } else {
          updateParams((next) => next.delete('category'));
        }
        return;
      }
      if (type === 'brand') {
        if (lockedBrandSlug) return;
        if (slug) {
          toggleBrand(slug);
        } else {
          updateParams((next) => next.delete('brand'));
        }
        return;
      }
      if (type === 'spec') {
        if (slug) {
          toggleSpecKey(slug);
        } else {
          updateParams((next) => next.delete('spec'));
        }
        return;
      }
      updateParams((next) => {
        next.delete(type);
      });
    },
    [
      lockedBrandSlug,
      lockedCategorySlug,
      setDeliveryFlag,
      toggleBrand,
      toggleCategory,
      toggleSpecKey,
      updateParams,
    ],
  );

  const clearAll = useCallback(() => {
    updateParams((next) => {
      const preservedQ = next.get('q');
      for (const key of Array.from(next.keys())) {
        next.delete(key);
      }
      if (preservedQ) {
        next.set('q', preservedQ);
      }
    }, false);
  }, [updateParams]);

  const activeFilterCount =
    (lockedCategorySlug ? 0 : filters.categories.length) +
    (lockedBrandSlug ? 0 : filters.brands.length) +
    filters.specKeys.length +
    (filters.minPrice !== undefined ? 1 : 0) +
    (filters.maxPrice !== undefined ? 1 : 0) +
    (filters.inStock ? 1 : 0) +
    (filters.discounted ? 1 : 0) +
    (filters.deliverySpeed !== 'any' ? 1 : 0) +
    (filters.pickupToday ? 1 : 0) +
    (filters.freeShipping ? 1 : 0) +
    (filters.onOrder ? 1 : 0);

  return {
    filters,
    searchParams,
    activeFilterCount,
    toggleCategory,
    toggleBrand,
    toggleSpecKey,
    setPriceRange,
    setInStock,
    setDiscounted,
    setDeliverySpeed,
    setPickupToday: (value: boolean) => setDeliveryFlag('pickupToday', value),
    setFreeShipping: (value: boolean) => setDeliveryFlag('freeShipping', value),
    setOnOrder: (value: boolean) => setDeliveryFlag('onOrder', value),
    setDeliveryRegion,
    setSort,
    setQuery,
    setPage,
    setPageSize,
    removeFilter,
    clearAll,
  };
}
