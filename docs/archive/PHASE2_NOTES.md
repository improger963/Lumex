# PHASE 2 NOTES — Public Storefront UI (LUMEX)

## 1. Pages Built
- **`HomePage` (`src/app/public/HomePage.tsx`)**:
  - Hero band (`h-auto min-h-[420px] md:min-h-[480px]` full-width) with parallax-enabled priority image (`0.1` scroll factor, disabled under `prefers-reduced-motion: reduce`), LUMEX H1 & subtitle, primary amber CTA (`/catalog`), and secondary outline CTA (`/contact`).
  - **Categories** grid: 8 top-level categories from `useCategories()` linking to `/category/:slug`.
  - **Featured Products** grid: 8 products from `useProducts({ featured: true, pageSize: 8 })` rendered via `ProductGrid` (`cols={4}`).
  - **Brands Strip**: all 15 brands from `useBrands()` inside a CSS scroll-snap container with desktop mouse drag-to-scroll and link navigation to `/catalog?brand=:slug`.
  - **Why LUMEX**: 3 value proposition cards (`ShieldCheck`, `Truck`, `Wrench`).
  - **CTA Search Banner**: dark `bg-lumex-graphite` band with search input submitting to `/search?q=...`.
- **`CatalogPage` (`src/app/public/CatalogPage.tsx`)**:
  - Breadcrumbs, localized H1/subtitle, and shared `CatalogBrowser` with sticky desktop filter sidebar (viewport-bounded scroll) and mobile filter `Sheet`.
- **`CategoryPage` (`src/app/public/CategoryPage.tsx`)**:
  - Looks up `/category/:slug` via `useCategories()`, renders `NotFoundPage` for unknown slugs, displays breadcrumbs, category hero, subcategories grid (if any), and `CatalogBrowser` with `lockedCategorySlug`.
- **`BrandPage` (`src/app/public/BrandPage.tsx`)**:
  - Serves `/brands` (15-brand directory linking to `/brand/:slug`), `/brand/:slug`, and `/brands/:slug` with `NotFoundPage` fallback for unknown slugs, breadcrumbs, brand banner, and `CatalogBrowser` with `lockedBrandSlug`.
- **`ProductPage` (`src/app/public/ProductPage.tsx`)**:
  - Looks up `/product/:slug` via `useProduct(slug)` with 404 fallback, breadcrumbs, `ProductGallery`, buy box (brand link, H1, monospace SKU, price + `oldPrice` + discount pill, `StockBadge`, stock-capped quantity stepper, Add to Cart with `cartStore.add` + toast, Quick Order stub `Dialog`, Compare toast, 3 key specs, delivery line), `Tabs` (Description, 2-column zebra Specs table, Delivery & Returns, Reviews empty state), 4 related products via `useRelatedProducts`, and `<head>` JSON-LD `Product` structured data (`usePageSeo`).
- **`SearchPage` (`src/app/public/SearchPage.tsx`)**:
  - Reads/updates `?q=` URL parameter, autofocuses the search input when `q` is empty, displays popular categories when idle, renders `CatalogBrowser` with active query results, pagination, and empty state (`search.empty`).
- **`NotFoundPage` (`src/app/public/NotFoundPage.tsx`)**:
  - Added `usePageSeo` (`404 — ... — LUMEX`) so 404 fallback routes also set compliant route titles.

## 2. Shared & Domain Components
- **Common (`src/components/common/`)**:
  - `LumexImage.tsx`: Lazy loading by default, `priority` mode (`loading="eager"`, `fetchPriority="high"`), `referrerPolicy="no-referrer"`, `.lumex-shimmer` placeholder while loading, and styled LUMEX fallback on load error.
  - `Breadcrumbs.tsx`: Accessible `nav[aria-label]` breadcrumb trail with chevron separators.
  - `StockBadge.tsx`: Semantic stock badge (`lumex-success` / `lumex-warning` / `lumex-stone`) with dot + explicit localized status text.
  - `PriceRange.tsx`: Min/Max numeric AMD inputs with `min <= max` validation and form submit application.
- **Product (`src/components/product/`)**:
  - `ProductCard.tsx`: Memoized (`React.memo`) card supporting `'grid'` and `'list'` variants, 100ms debounced hover prefetch (`queryClient.prefetchQuery(['product', slug])`), discount badge, out-of-stock indicator, and floating amber `+` quick-add button wired to `cartStore.add` + `toast.success`.
  - `ProductGrid.tsx`: Uses `<StaggerList>` + `<StaggerItem>` for grid (`cols={3 | 4}`) or list layout, shimmer skeletons during loading, and custom `emptyState`.
  - `ProductGallery.tsx`: Square stage with `AnimatePresence` fade swap, hover `scale-[1.03]`, prev/next buttons, keyboard `ArrowLeft`/`ArrowRight` navigation, and thumbnail strip.
- **Catalog (`src/components/catalog/`)**:
  - `FilterSidebar.tsx`: `<fieldset>` / `<legend>` grouped category checkboxes (hierarchical `parentId` indentation + locked state), brand checkboxes, `PriceRange`, in-stock checkbox, and Clear All trigger.
  - `ActiveFilterChips.tsx`: Dismissible active filter chips (`category`, `brand`, `minPrice`, `maxPrice`, `inStock`, `q`) plus non-dismissible lock chips on Category/Brand pages.
  - `CatalogToolbar.tsx`: `aria-live="polite"` result count, shadcn `Select` sort control (`new`, `price_asc`, `price_desc`, `name`), mobile Filter `Sheet` trigger, and grid/list toggle.
  - `Pagination.tsx` (`CatalogPagination`): Wraps shadcn `Pagination` with ellipsis and URL query link preservation.
  - `CatalogBrowser.tsx`: Shared responsive catalog browser orchestrating filters, URL sync, sorting, pagination, error retry, and mobile left `Sheet`.

## 3. Hooks & API Extensions
- **`src/hooks/useProductFilters.ts` (new)**: Synchronizes `category`, `brand`, `minPrice`, `maxPrice`, `inStock`, `q`, `sort`, and `page` with `useSearchParams`, supports `lockedCategorySlug` & `lockedBrandSlug`, resets `page` to `1` on filter/sort mutations, preserves `q` on `clearAll()`, and computes `activeFilterCount`.
- **`src/hooks/useProduct.ts`**: Added `useRelatedProducts(productId, limit = 4)` wrapping `apiClient.getRelatedProducts`. Keep existing `useProduct` intact.
- **`src/hooks/useProducts.ts`**: Added `placeholderData: keepPreviousData` from `@tanstack/react-query` so pagination/filter transitions remain smooth without jarring resets. Keep existing hook signature intact.
- **`src/services/types.ts` & `src/services/mockApi.ts`**: Extended `GetProductsParams` with optional `categoryIds`, `brandIds`, and `inStock` (keeping existing `categoryId` / `brandId` backwards-compatible).

## 4. i18n Keys Added (`src/lib/i18n.ts`, `hy` + `ru`)
- Added complete bilingual translations under `common` (`addToCart`, `outOfStock`, `apply`, `clear`, `backToHome`, `breadcrumbHome`, `allCategories`, `allBrands`, `loading`), `home` (hero, categories, featured, brands, whyLumex, cta), `catalog` (title, subtitle, filters, sort options, empty, viewMode, pagination), `categoryPage`, `brandPage`, `product` (SKU, stock statuses, quantity, quick order dialog, compare, specs, tabs, related, reviews), `search`, and `toast` (`addedToCart`, `compareStub`).
- Updated `pages.homeSeoTitle` so all routes end with `— LUMEX`.

## 5. Layout, Navigation & Routing Updates
- **`src/router.tsx`**: Converted all public routes to `React.lazy(...)` imports and added `brand/:slug` alongside `brands` and `brands/:slug`.
- **`src/app/public/PublicLayout.tsx`**: Wrapped `<Outlet />` in `<Suspense fallback={<PageLoader />}>` and made `<main>` full-width on `/` while keeping `max-w-[1280px] px-4 py-8 sm:px-6` on sub-routes.
- **`src/components/layout/Header.tsx`**: Adjusted tablet (`md:`) nav spacing and moved secondary tagline/cart text label to `lg:` to eliminate horizontal overflow at `768px`.

## 6. Performance & Bundle Sizes
- **Performance measures**:
  - Route-level code splitting via `React.lazy()` + `<Suspense>`.
  - `placeholderData: keepPreviousData` in `useProducts`.
  - `React.memo` on `ProductCard` + 100ms debounced product detail prefetch on card hover.
  - Eager `fetchPriority="high"` hero image (`LumexImage priority`) and lazy loading on below-the-fold catalog/card images.
- **Bundle Size Comparison (`npm run build`)**:
  - **Before Phase 2**:
    - `dist/index.html`: `1.68 kB` (`0.80 kB` gzip)
    - CSS (`dist/assets/index-*.css`): `71.18 kB` (`12.07 kB` gzip)
    - Main JS (`dist/assets/index-*.js`): `1,236.68 kB` (`385.44 kB` gzip)
  - **After Phase 2**:
    - `dist/index.html`: `1.68 kB` (`0.79 kB` gzip)
    - CSS (`dist/assets/index-DB_skhy4.css`): `88.95 kB` (`14.87 kB` gzip)
    - Main JS (`dist/assets/index-W25x3N9e.js`): `1,088.80 kB` (`342.81 kB` gzip) — **-147.88 kB (-42.63 kB gzip)** reduction in entry JS bundle via lazy route chunks:
      - `HomePage-BMqU10a4.js`: `15.43 kB` (`3.72 kB` gzip)
      - `CatalogPage-BIS-DZ6v.js`: `1.08 kB` (`0.52 kB` gzip) + shared `CatalogBrowser-Bv3eoeuZ.js`: `24.11 kB` (`6.75 kB` gzip), `ProductGrid-DPXq_QZY.js`: `21.56 kB` (`6.37 kB` gzip), `Pagination-CXZUjuWN.js`: `46.35 kB` (`14.75 kB` gzip)
      - `CategoryPage-CN9cONsQ.js`: `3.36 kB` (`1.21 kB` gzip)
      - `BrandPage-BqdTJrQA.js`: `4.94 kB` (`1.45 kB` gzip)
      - `ProductPage-YelRFjgH.js`: `29.11 kB` (`7.64 kB` gzip)
      - `SearchPage-B_3UHjSV.js`: `4.60 kB` (`1.81 kB` gzip)
      - `NotFoundPage-DWCa_HNu.js`: `1.31 kB` (`0.55 kB` gzip)
