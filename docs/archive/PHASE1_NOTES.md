# Phase 1 Notes — Foundation (`ՊՐՈԳՈՐԾԻՔ`)

## 1. Removed / Cleaned Up
- Removed `@google/genai` from `package.json`.
- Replaced starter placeholder `src/App.tsx` and `src/main.tsx` with React Router v7 + TanStack Query + i18next foundation.
- Removed `next-themes` import from generated `src/components/ui/sonner.tsx` so zero `next/*` or Next.js dependencies remain.
- Note: The workspace initialized as a clean Vite + React 19 SPA without legacy `app/`, `lib/next-compat/`, `scripts/`, or `data/` files.

## 2. Added Architecture & Dependencies
- **Routing**: `react-router-dom` v7 (`createBrowserRouter`) in `src/router.tsx`, with `<PublicLayout />`, standalone `/admin/login`, and lazy-loaded role-guarded `/admin/*` routes.
- **State**:
  - `useCartStore` (`src/store/cartStore.ts`): Persisted `{ productId, qty }` list + `count` + `subtotal(productsById)` selector (prices are never stored in cart).
  - `useAuthStore` (`src/store/authStore.ts`): Persisted `{ user, token, role }`.
  - `useUiStore` (`src/store/uiStore.ts`): `lang` (`'hy' | 'ru'`), `cartOpen`, `mobileMenuOpen`.
- **Server State & Hooks**: `@tanstack/react-query` v5 (`staleTime: 5m`, `retry: 1`, `refetchOnWindowFocus: false`) via `src/hooks/*` and `src/hooks/admin/*`, all consuming `src/services/apiClient.ts`.
- **Forms & Validation**: `react-hook-form`, `zod`, `@hookform/resolvers` in `src/lib/validation.ts` (`phoneSchema` normalizing `0XXXXXXXX` / `+374XXXXXXXX` to `+374XXXXXXXX`, `emailSchema`, `passwordSchema`, `productFormSchema`, `orderFormSchema`).
- **UI & Styling**: Tailwind CSS v4 + `shadcn/ui` components in `src/components/ui/`, plus `sonner`, `lucide-react`, `recharts`, `@tanstack/react-table`, `@tanstack/react-virtual`.
- **i18n**: `i18next` + `react-i18next` (`hy` default, `ru` secondary) persisted in `localStorage` (`progorcik_lang`).

## 3. Mock API Contract (`src/services/mockApi.ts` via `src/services/apiClient.ts`)
- Simulates `200–400ms` latency and `~5%` transient `ApiError(503)` failures across endpoints.
- **Public**: `getProducts`, `getProduct`, `getCategories`, `getBrands`, `getRelatedProducts` (filtering, sorting, and pagination executed inside the mock API).
- **Orders**:
  - `createOrder`: Ignores client prices; recomputes `subtotal`, `discount`, `shipping.cost` (from `REGIONS`), and `total` from stored products and coupons, and decrements product stock in IndexedDB.
  - `getOrder(orderId, phone)`: Verifies either an exact normalized phone match or a matching last-4-digits suffix (when `>= 4` digits are provided).
- **Auth**: `login`, `register`, `me`, `logout`, `getMyOrders`.
- **Admin (RBAC enforced via `useAuthStore`)**: `adminGetProducts`, `adminCreateProduct`, `adminUpdateProduct`, `adminDeleteProduct`, `adminToggleProduct`, `adminGetOrders`, `adminGetOrder`, `adminUpdateOrderStatus`, `adminGetUsers` (`admin` role only), `adminGetCoupons`, `adminCreateCoupon`, `adminUpdateCoupon`, `adminDeleteCoupon`, `adminGetStats`.

## 4. Seed Data Shape (`src/services/db.ts` & `src/services/seed.ts`)
- Database: IndexedDB `progorcik_db` v1 via `idb` with stores `products`, `categories`, `brands`, `orders`, `users`, `coupons`, `meta`.
- Seeded idempotently on first boot (`meta.seeded === true`) behind a full-screen `SeedGate` loader:
  - **20** bilingual tool categories (`hy` + `ru`)
  - **15** brands (BOSCH, MAKITA, DEWALT, MILWAUKEE, KNIPEX, STANLEY, BLACK+DECKER, HILTI, METABO, RYOBI, WERA, FESTOOL, HUSQVARNA, GARDENA, KARCHER)
  - **300** bilingual products (`3,000–250,000 AMD`, `2–4` picsum images each, `3–6` bilingual specs, `~10` inactive, `~20` out-of-stock)
  - **10** users (`admin@progorcik.am / admin123`, `manager@progorcik.am / manager123`, plus 8 customers)
  - **50** orders across all statuses over the past 60 days
  - **5** coupons (`WELCOME10`, `SAVE5000`, `PRO15`, `MASTER3000`, `WINTER20`)

## 5. Commands
```bash
npm run dev       # Start Vite dev server on port 3000
npm run build     # Production bundle via Vite
npx tsc --noEmit  # Strict TypeScript type check
```
