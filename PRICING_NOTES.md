# Product Cost + Markup Pricing Notes

## 1. Data Model (`src/services/types.ts`)
- **`Product`** (stored in IndexedDB `products` store):
  - `cost: number` — Internal product cost price in AMD (admin-only, `> 0`).
  - `markupPercent: number` — Percentage added over cost (`0` to `500`, supports 1 decimal place).
  - `price: number` — Customer-facing selling price in AMD (`> 0`), computed server-side from `cost` and `markupPercent`.
  - `oldPrice?: number` — Optional promotional compare-at price, kept completely independent from cost/markup pricing.
- **`PublicProduct`**:
  - `Omit<Product, 'cost' | 'markupPercent'>` — Used by all public catalog hooks, pages, cards, and cart views.
- **`AdminProduct`**:
  - `Product & { margin: number; marginPercent: number }` — Returned by admin product queries and mutations (`adminGetProducts`, `adminGetProduct`, `adminCreateProduct`, `adminUpdateProduct`, `adminToggleProduct`, `adminBulkToggleProducts`, `adminBulkUpdateMarkup`).
- **`ProductPayload`**:
  - `Omit<Product, 'id' | 'createdAt' | 'price'> & { price?: number }` — Admin product forms submit `cost` and `markupPercent`; any client-supplied `price` is ignored by the API.
- **`StoreSettings.defaultMarkupPercent`** (`number`, `0–500`):
  - Default markup percentage prefilled when creating a new product.
- **`AdminStats.avgMarginPercent`**:
  - Average `marginPercent` across all active products, displayed on the admin dashboard.

## 2. Pricing & Margin Formulas (`src/lib/pricing.ts`)
- **`roundTo10(value)`**: Rounds positive values to the nearest 10 AMD (`Math.max(10, Math.round(value / 10) * 10)`), guaranteeing `price > 0` for any positive `cost`.
- **Selling Price**: `computeSellingPrice(cost, markupPercent) = roundTo10(cost * (1 + markupPercent / 100))`
- **Admin Margin (Profit)**:
  - `margin = price - cost` (AMD)
  - `marginPercent = Math.round(((margin / price) * 100) * 10) / 10` (gross margin % of selling price, rounded to 1 decimal)
- **Separation from Discounts (`oldPrice`)**:
  - `price` is strictly determined by `cost` and `markupPercent`.
  - If `oldPrice` exists on a product and `price >= oldPrice` after a cost/markup change (or bulk markup update), `oldPrice` is cleared unless explicitly set higher.

## 3. Reverse Mode (`src/app/admin/ProductFormPage.tsx`)
- Toggling **"Հաշվել markup-ը վաճառքի գնից"** reveals a **"Վաճառքի գին"** input.
- On blur (or pressing `Enter`):
  - Requires `cost > 0`. If `cost` is missing or `<= 0`, the hint **"Նախ լրացրեք ինքնարժեքը"** is shown.
  - Otherwise computes `computeMarkupFromPrice(sellingPrice, cost) = Math.round((((sellingPrice / cost) - 1) * 100) * 10) / 10` and populates `markupPercent`, triggering live recomputation and Zod validation (`0–500`).

## 4. Default Markup (`src/app/admin/SettingsPage.tsx`)
- Under **"Գնագոյացում"**, admins configure **"Լռելյայն ավելացում (%)"** (`defaultMarkupPercent`, `0–500`).
- New product forms prefill `markupPercent` from `StoreSettings.defaultMarkupPercent` (as long as the field has not been edited yet).
- Updating `defaultMarkupPercent` does **not** retroactively alter existing products.

## 5. Public vs. Admin Exposure (`src/services/mockApi.ts`)
- **`toPublicProduct`**: Strips `cost`, `markupPercent`, `margin`, and `marginPercent` from every object returned by `getProducts`, `getProduct`, and `getRelatedProducts`. Public TypeScript components and pages type items as `PublicProduct`.
- **`toAdminProduct`**: Attaches computed `margin` and `marginPercent` for `admin` and `manager` endpoints (`adminGetProducts`, `adminGetProduct`, etc.); `margin` and `marginPercent` are never persisted in IndexedDB.
- **`adminCreateProduct` / `adminUpdateProduct`**: Recompute `price` server-side, ignore client `price`, and throw `ApiError(400, 'INVALID_COST')` or `ApiError(400, 'INVALID_MARKUP')` on invalid inputs.
- **Settings isolation**: `adminGetSettings()` strips `defaultMarkupPercent` unless the active session role is `admin` or `manager`.
- **Dashboard & Orders**: Low-stock alerts and recent orders never display `cost`.

## 6. Seed Migration (`src/services/seed.ts`)
- Bumped `CURRENT_SEED_VERSION` to `5`.
- `buildDefaultStoreSettings` initializes `defaultMarkupPercent: 50`.
- Each of the 300 seeded products generates `cost` at `30%–70%` of the template target price (rounded to nearest 10 AMD, min 100), calculates `markupPercent = computeMarkupFromPrice(targetPrice, cost)`, and sets `price = computeSellingPrice(cost, markupPercent)`.

## 7. Bulk Markup Update (`src/app/admin/ProductsListPage.tsx`)
- Products table displays toggleable **Ինքնարժեք** (stone mono) and **Մարժա %** (`success` if `>= 30%`, `stone` otherwise) columns, visible by default for admins.
- Selecting rows exposes the **"Փոխել ավելացումը"** bulk action dialog (`0–500%`).
- Submitting invokes `adminBulkUpdateMarkup(ids, markupPercent)`, which validates `markupPercent`, recomputes `price` for every selected product in an IndexedDB transaction, preserves `oldPrice` only if still `> price`, and invalidates both admin and public product query caches.
