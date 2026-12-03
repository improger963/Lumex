# Internal Product Code Notes

## Overview
Every product in LUMEX has a unique, sequential, admin-only **internal code** (`internalCode: number`) starting at `1000` and incrementing by `+1` per created product. It is independent of `sku`, immutable after creation, never recycled on deletion, and stripped from all public storefront API responses.

## Data Model & Types (`src/services/types.ts`)
- `Product.internalCode: number` — required numeric identifier assigned strictly on creation.
- `PublicProduct = Omit<Product, 'cost' | 'markupPercent' | 'internalCode'>` — guarantees type-level exclusion from storefront queries.
- `ProductPayload` omits `internalCode` (clients never send it).
- `AdminProductSort` adds `'internalCode_asc' | 'internalCode_desc'`.

## Counter Storage & Atomicity (`src/services/db.ts`, `src/services/mockApi.ts`)
- `DB_VERSION = 4` adds the `'by-internal-code'` index (`unique: false` for safe schema upgrade on existing IndexedDB instances prior to re-seeding).
- The `meta` object store holds `{ key: 'nextInternalCode', value: number }`.
- Inside `adminCreateProduct`:
  1. Validation (`cost`, `markupPercent`, `originalPrice`, `discount`) runs prior to opening the write transaction.
  2. One single `readwrite` transaction over `['products', 'meta']` performs slug check (`by-slug`), SKU uniqueness check, reads `meta.get('nextInternalCode')`, computes `assignedInternalCode = Math.max(metaNextCode, maxExistingCode + 1)`, writes the product with `internalCode: assignedInternalCode`, and atomically writes `nextInternalCode: assignedInternalCode + 1`.
  3. Any error inside the transaction aborts cleanly so the counter never advances on failed creates, while IndexedDB transaction serialization prevents duplicate codes during concurrent creates.
- `adminUpdateProduct` strips any client-supplied `internalCode` and preserves `existing.internalCode`.
- `adminDeleteProduct` and `adminBulkDeleteProducts` never decrement `nextInternalCode`, so deleted codes are never reused.

## Seed & Migration (`src/services/seed.ts`)
- `CURRENT_SEED_VERSION = 7` (incremented from v6 used by the prior Discount release so existing v5/v6 browsers re-seed cleanly).
- `buildSeedProducts(nowMs)` generates the 300 products, sorts a copy stably by `(createdAt ASC, slug ASC)`, assigns sequential `internalCode` values `1000..1299`, and writes `meta.nextInternalCode = 1300`.
- `ensureSeeded()` also ensures `meta.nextInternalCode` is backfilled to `max(1000, maxExistingCode + 1)` if missing on an already-seeded database.

## Public Stripping & Isolation
- `toPublicProduct()` in `src/services/mockApi.ts` strips `internalCode` alongside `cost`, `markupPercent`, `margin`, `marginPercent`, `discountStatus`, and `discountPercent` (`'internalCode' in publicProduct === false`).
- `filterAndSortProducts(..., allowInternalCodeSearch = false)` only matches `p.internalCode` for search query `q` when called from `adminGetProducts` (`true`); public `getProducts` (`false`) never searches or exposes internal codes.
- `OrderItem` does not store `internalCode`; customer-facing order endpoints (`getOrder`, `getMyOrders`, `getMyOrder`) contain no internal codes.

## Admin UX
- **Product Form (`src/app/admin/ProductFormPage.tsx`)**: Read-only `Ներքին կոդ` card at the top of the right sidebar displays `#1042` (`text-price font-mono`) with a copy-on-click button (toast `Պատճենվեց`) in edit mode, and the caption `Կշնորհվի պահպանելիս` in create mode.
- **Products List (`src/app/admin/ProductsListPage.tsx`)**: Adds a sortable numeric `Կոդ` column first after the selection checkbox, supports exact/prefix code search (`Փնտրել անուն, SKU կամ կոդ`), and copies the code with toast feedback when clicked.
- **Admin Orders (`src/app/admin/OrdersListPage.tsx`, `src/app/admin/OrderDetailPage.tsx`)**: Resolves product codes from admin product data (`adminGetProducts`), shows `#code · SKU` captions in order items, adds a mono `Կոդ` column before the product column in Order Detail, and lets `adminGetOrders` match product `internalCode` in search `q`.
