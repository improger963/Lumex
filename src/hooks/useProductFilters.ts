import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ProductSort } from '../services/types';

export type ProductFiltersState = {
  categories: string[];
  brands: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock: boolean;
  discounted: boolean;
  q: string;
  sort: ProductSort;
  page: number;
};

export type UseProductFiltersOptions = {
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
};

const VALID_SORTS: readonly ProductSort[] = [
  'new',
  'featured',
  'price_asc',
  'price_desc',
  'name',
];

function parseSlugList(searchParams: URLSearchParams, key: string): string[] {
  const allValues = searchParams.getAll(key);
  const parsed = allValues
    .flatMap((entry) => entry.split(','))
    .map((item) => item.trim())
    .filter(Boolean);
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

    const urlCategories = parseSlugList(searchParams, 'category');
    const categories = lockedCategorySlug
      ? [lockedCategorySlug]
      : urlCategories;

    const urlBrands = parseSlugList(searchParams, 'brand');
    const brands = lockedBrandSlug ? [lockedBrandSlug] : urlBrands;

    const minPrice = parseOptionalNumber(searchParams.get('minPrice'));
    const maxPrice = parseOptionalNumber(searchParams.get('maxPrice'));
    const inStockRaw = searchParams.get('inStock');
    const inStock = inStockRaw === 'true' || inStockRaw === '1';
    const discountedRaw = searchParams.get('discounted');
    const discounted = discountedRaw === 'true' || discountedRaw === '1';
    const q = searchParams.get('q') ?? '';

    return {
      categories,
      brands,
      minPrice,
      maxPrice,
      inStock,
      discounted,
      q,
      sort,
      page,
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

  const removeFilter = useCallback(
    (
      type:
        | 'category'
        | 'brand'
        | 'minPrice'
        | 'maxPrice'
        | 'inStock'
        | 'discounted',
      slug?: string,
    ) => {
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
      updateParams((next) => {
        next.delete(type);
      });
    },
    [lockedBrandSlug, lockedCategorySlug, toggleBrand, toggleCategory, updateParams],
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
    (filters.minPrice !== undefined ? 1 : 0) +
    (filters.maxPrice !== undefined ? 1 : 0) +
    (filters.inStock ? 1 : 0) +
    (filters.discounted ? 1 : 0);

  return {
    filters,
    searchParams,
    activeFilterCount,
    toggleCategory,
    toggleBrand,
    setPriceRange,
    setInStock,
    setDiscounted,
    setSort,
    setQuery,
    setPage,
    removeFilter,
    clearAll,
  };
}
