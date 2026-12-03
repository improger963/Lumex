# LUMEX — Visual Restyle Notes (Aesop × Hilti Editorial)

**Scope**: Visual layer only. Zero changes to mock API (`services/*`), Zustand stores (`store/*`), React Query hooks (`hooks/*`), router paths (`router.tsx`), Zod validation (`lib/validation.ts`), or i18n keys (`lib/i18n.ts`).

---

## 1. Design System & Token Changes
- **`DESIGN_SYSTEM.md`** (updated first as single source of truth):
  - **60 / 30 / 10 Material Allocation**: Warm alabaster (`#FAF9F5`), neutral stone (`#F1EFE7` / `#E2DED4`), restrained obsidian (`#121210`) & confident sage emerald (`#5B9E62` / `#24592B` high-contrast AA text ink).
  - **Semantic Badge Ink Tokens**: Added `--lumex-success-text` (`#1F5436`), `--lumex-warning-text` (`#7C4306`), `--lumex-error-text` (`#83241B`), `--lumex-info-text` (`#1E4B63`).
  - **Typography Scale**: Added `h4` (`1.125rem` Manrope semibold) and `overline` (`0.6875rem` uppercase `0.18em` tracking); `h1–h3` set to `font-serif` (`Cormorant Garamond` / `Noto Serif Armenian`), body `Manrope`, numeric ledger values (`prices`, `SKUs`, `internalCode`, `order IDs`) `JetBrains Mono` with `tabular-nums`.
  - **Strict 3-Level Shadow Scale**: `shadow-soft`, `shadow-card`, `shadow-hover` (`shadow-float` aliased to `shadow-hover`).
  - **Container Widths**: Storefront `max-w-[1320px]`, Admin `max-w-[1440px]`.
- **`tailwind.config.ts` & `src/index.css`**:
  - Synchronized all `@theme inline` and `:root` CSS variables with `DESIGN_SYSTEM.md`.
  - Added `--lumex-container: 1320px`, `.lumex-fallback-surface`, unified `.focus-ring` (`focus-visible:ring-2 focus-visible:ring-lumex-mint-deep`), and global `@media (prefers-reduced-motion: reduce)` rule disabling CSS animation/transition durations (`0.01ms !important`).
- **`src/providers.tsx`**:
  - Wrapped root app in Motion `<MotionConfig reducedMotion="user">`.

---

## 2. Shared UI Primitives & Unified Pagination
- **`src/components/ui/*`**:
  - Restyled `button.tsx`, `badge.tsx`, `input.tsx`, `textarea.tsx`, `select.tsx`, `checkbox.tsx`, `radio-group.tsx`, `table.tsx`, `tabs.tsx`, `dialog.tsx`, `sheet.tsx`, `sonner.tsx`, `tooltip.tsx`, and `pagination.tsx` onto strict design tokens, 3-level shadows, unified `focus-visible:ring-lumex-mint-deep` focus rings, and `44px` minimum mobile touch targets (`h-11 sm:h-*` / `size-11 sm:size-*`).
- **One Unified Pagination (`src/components/common/Pagination.tsx`)**:
  - Consolidated storefront (`src/components/catalog/Pagination.tsx`), customer account (`OrdersPage`), and admin (`src/components/admin/TablePagination.tsx`) onto a single shared `Pagination` built on `ui/pagination.tsx`, supporting anchor links (`getPageHref`), button navigation, ellipsis truncation, optional admin summary + page-size `<select>`, `44px` mobile touch targets, and smooth/reduced-motion scroll-to-top.

---

## 3. Token Parity, Imagery & Responsive Polish
- **Raw `<img>` Purge (`<LumexImage />` everywhere)**:
  - Replaced remaining raw `<img>` elements in `src/app/admin/BrandsPage.tsx` and `src/components/admin/ImageUploader.tsx` with `<LumexImage />`.
- **Raw Hex & Arbitrary Class Purge**:
  - Replaced hardcoded hex colors and arbitrary shadows/radii with semantic tokens/CSS vars in:
    - `src/components/common/LumexImage.tsx` (`.lumex-fallback-surface` + `currentColor`)
    - `src/app/public/NotFoundPage.tsx`, `src/components/common/EmptyState.tsx`, `src/components/admin/EmptyStateAdmin.tsx` (SVG `fill-lumex-*` / `stroke-lumex-*`)
    - `src/components/admin/StatsCard.tsx` (`text-lumex-success-text`, `text-lumex-error-text`)
    - `src/app/admin/DashboardPage.tsx` (Recharts `var(--lumex-mint)`, `var(--lumex-mint-deep)`, `var(--lumex-mist)`, `var(--lumex-stone)`, `var(--card)`, `var(--shadow-card)`)
    - `src/components/home/HomeBelowFold.tsx` (`from-lumex-graphite/90 via-lumex-graphite/30`)
    - `src/app/public/HomePage.tsx` (`max-w-[1320px]`, `rounded-2xl`)
    - `src/components/layout/Header.tsx`, `src/components/layout/Footer.tsx`, `src/components/common/Section.tsx`, `src/app/public/PublicLayout.tsx` (`max-w-[1320px]`, `shadow-card`)
- **Responsive Touch Targets, Sticky Layout & Focus Rings**:
  - `src/app/public/ProductPage.tsx`: sticky desktop gallery (`lg:sticky lg:top-24 lg:self-start`), `44px` quantity controls (`w-11 h-12`).
  - `src/components/product/ProductCard.tsx`: visible Quick Add (`h-11`) on mobile touch screens (`translate-y-0 sm:translate-y-full sm:group-hover/card:translate-y-0`).
  - `src/components/catalog/CatalogToolbar.tsx` & `src/app/public/CartPage.tsx`: `44px` mobile controls (`size-11 sm:size-8`, `h-11 sm:h-9`).
  - Unified `focus-visible:ring-2 focus-visible:ring-lumex-mint-deep` across `PublicLayout.tsx`, `AdminLayout.tsx`, `CheckoutPage.tsx`, `DataTable.tsx`, `ProductFormPage.tsx`, `CategoriesPage.tsx`, `DiscountsPage.tsx`, `UsersPage.tsx`, `OrdersListPage.tsx`, `OrderDetailPage.tsx`, `ProductsListPage.tsx`.

---

## 4. Verification & Smoke Tests
- **WCAG AA Contrast Verification (Computed)**:
  - `lumex-graphite` (`#121210`) on `lumex-white` (`#FAF9F5`): **17.80:1**
  - `lumex-graphite` (`#121210`) on `lumex-sand` (`#F1EFE7`): **16.29:1**
  - `lumex-graphite` (`#121210`) on `lumex-mint` (`#5B9E62`): **5.82:1**
  - `lumex-stone` (`#595952`) on `lumex-white` (`#FAF9F5`): **6.70:1**
  - `lumex-mint-deep` (`#24592B`) on `lumex-white` (`#FAF9F5`): **7.85:1**
  - Semantic badge inks on `#FFFFFF`: `success-text` **8.82:1**, `warning-text` **7.89:1**, `error-text` **9.40:1**, `info-text` **9.37:1**.
- **Static & Build Checks**:
  - `grep -rnE '#[0-9a-fA-F]{3,8}|<img\b|shadow-\[|rounded-\[|max-w-\[1280px\]|focus:outline-none' src/app src/components` -> **0 violations** (only internal `<img>` inside `LumexImage.tsx`).
  - `npm run lint && npm run build` -> **PASS** (exit code `0`, production bundle built in `1.71s`).
- **Blocked Runtime Environment Checks**:
  - Container environment lacks Chromium/Playwright browser binaries (`which chromium google-chrome firefox` empty; `/root/.cache/ms-playwright/b` empty). Live headless browser pixel screenshots, responsive DOM bounding-box measurements (`375/768/1280/1536 px`), live interactive storefront click-through (Smoke Test 5), and live interactive admin click-through (Smoke Test 6) are marked **`BLOCKED`** pending verification in a real browser / Playwright runner.
