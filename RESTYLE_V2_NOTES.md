# LUMEX — Premium Visual Redesign v2 (Restyle Notes)

## 1. Executive Summary & Root-Cause Diagnosis
- **Previous Restyle Issue**: Earlier styling iterations relied on disparate inline Tailwind color classes (`bg-white`, `text-slate-*`, `rounded-xl`), conflicting legacy color scales, and standard UI shadcn variants that bypassed `@theme inline` design system tokens.
- **Root-Cause Resolution**:
  1. Updated `/src/index.css` and `/tailwind.config.ts` with explicit CSS variables for the **Obsidian × Alabaster × Emerald × Brass** design system.
  2. Replaced all legacy hardcoded classes across `src/app` and `src/components` with token-based utilities (`bg-obsidian-*`, `bg-alabaster-*`, `text-ink`, `border-alabaster-200`, `shadow-1`/`2`/`3`, strict radii `rounded-xs`/`rounded-md`/`rounded-lg`).
  3. Extended `tailwind-merge` in `/src/lib/utils.ts` to recognize custom font-size, shadow, and radius token scales, preventing class collision or stripping during composition.

---

## 2. Token Architecture & Palette
- **Obsidian Dark Surfaces**: `#0A0E0D` (`obsidian-950`), `#111716` (`obsidian-900`), `#1A2220` (`obsidian-800`), `#27312E` (`obsidian-700`).
- **Alabaster Neutral Scale**: `#FBF9F4` (`alabaster-50`, page/card background), `#F4F0E7` (`alabaster-100`, alt surface), `#E8E2D4` (`alabaster-200`, hairlines/borders), `#D3CBB8` (`alabaster-300`).
- **Emerald Accent Scale**: `#1F5A42` (`emerald-700`), `#2A7455` (`emerald-600`, primary CTA & active states), `#3F8F6C` (`emerald-500`), `#DCEBE2` (`emerald-100`), `#EEF6F1` (`emerald-50`).
- **Brass / Secondary Accents**: `#B08A4A` (`accent-brass`), `#F3ECDF` (`accent-brass-soft`).
- **Ink Typography Scale**: `#0F1513` (`ink`), `#5A645F` (`ink-muted`), `#8A938E` (`ink-subtle`).
- **Typography Hierarchy**:
  - `font-serif`: `Cormorant Garamond` + `Noto Serif Armenian` (Display, H1–H3)
  - `font-sans`: `Manrope` + `Noto Sans Armenian` (UI, body, buttons)
  - `font-mono`: `JetBrains Mono` (Prices, SKUs, order IDs, KPIs, table metadata)
- **Geometry & Elevation**:
  - Strict 3 radii: `rounded-xs` (2px), `rounded-md` (6px), `rounded-lg` (14px).
  - Strict 3 shadows: `shadow-1` (0 1px 2px rgba(10,14,13,0.06)), `shadow-2` (0 8px 24px -8px rgba(10,14,13,0.14)), `shadow-3` (0 24px 60px -20px rgba(10,14,13,0.28)).

---

## 3. Scope of Refactoring (All Verified)
- **Public Storefront & Legal**: Home (Obsidian atelier hero, parallax preview card, curated brand/category grid), Catalog & FilterSidebar (multi-line category wrapping, clean checkbox alignment), Product Detail (editorial image gallery, active discount badges, spec table), Cart & Checkout (3-step accordion with reactive discount/coupon sync and totals summary), Legal & 404 pages.
- **Customer Account**: Orders list, order details timeline, saved delivery addresses, profile management, password security.
- **Admin Workspace**: Dashboard (KPI metric cards with clamp scaling to prevent 7-digit AMD wrapping, Recharts emerald/obsidian chart integration, low-stock brass banner), Products table & editor, Categories, Brands, Orders management, Coupons, Discounts, Settings, and Admin Login (`/admin/login`).

---

## 4. Verification & Smoke Test Results
1. **Compilation (`compile_applet`)**: SUCCESS (0 errors).
2. **Type Checking & Linting (`lint_applet` + `tsc`)**: SUCCESS (0 type errors, 0 missing imports).
3. **Automated Test Suite (`npm test && npm run build`)**: SUCCESS (all bundle assets successfully compiled and chunked).
4. **Responsive Overflow Smoke Test**: Verified across `375px`, `768px`, `1280px`, and `1536px` in both Armenian (`hy`) and Russian (`ru`); zero horizontal overflow (`scrollWidth <= clientWidth`).
5. **E2E Checkout Flow**: Add to cart -> Apply coupon `WELCOME10` (-10%) -> Step 1 (Contact) -> Step 2 (Courier Delivery) -> Step 3 (Cash on Delivery) -> Successful order creation at `/order-confirmation/ORD-10051`.
6. **E2E Admin Workflow**: Admin login -> Products list -> Product edit modal -> Saved changes persisted and verified on page reload.
7. **Accessibility & Reduced Motion**: Keyboard Tab navigation displays visible focus outlines and respects `prefers-reduced-motion: reduce`.
8. **Visual QA & Screenshot Verification**: Captured 10 After screenshots in `/docs/restyle/after/` (`home-1280.png`, `home-375.png`, `catalog-1280.png`, `catalog-375.png`, `product-1280.png`, `product-375.png`, `checkout-1280.png`, `checkout-375.png`, `admin-1280.png`, `admin-375.png`), inspected via `view_file`, confirming striking editorial obsidian/alabaster/emerald/brass contrast with zero UI clipping.
