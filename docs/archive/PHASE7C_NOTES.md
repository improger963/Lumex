# Phase 7C Notes — Admin + Account Polish (LUMEX)

## Summary of Changes
Applied LUMEX Design System v2 (Soft Mint / Salad palette: warm white `#FAFAF8`, sand `#F4F1EC`, mist `#E8E4DD`, graphite `#1F1F1D`, stone `#6B6B66`, mint `#6BAF6B`, mint-hover `#5A9A5A`, mint-soft `#D4E8D4`, mint-deep `#3F7A3F`) across all Admin, Customer Account, and Public Auth pages while preserving all router paths, mock API contracts, hooks, store APIs, and bilingual (`hy` + `ru`) i18n coverage.

---

## Part 1 — Admin Polish (Denser, Tool-First)
- **Layout & Navigation (`AdminLayout.tsx`, `AdminSidebar.tsx`, `AdminBreadcrumb.tsx`)**:
  - 260px white sidebar (`border-r border-lumex-mist`) with mobile `Sheet` drawer, grouped navigation (`Dashboard`, `Catalog`, `Orders`, `Marketing`, `System`), `layoutId` mint left indicator (`bg-lumex-mint`), mint-soft active row, and initials avatar footer.
  - Sticky `h-16` frosted header (`bg-lumex-white/80 backdrop-blur-md`) with `AdminBreadcrumb`, low-stock `Bell` link with mint dot (`useAdminStats()`), user role badge, language switch, and `max-w-[1440px]` content container wrapped in `<PageTransition>`.
- **Dashboard (`DashboardPage.tsx`)**:
  - 4 `StatsCard` widgets (`bg-lumex-white rounded-lg shadow-card`), `recharts` `AreaChart` (`h-[320px]`) with `#6BAF6B` gradient fill and `#5A9A5A` stroke, warning-styled low-stock alert (`bg-lumex-warning/10`), recent orders table with `StatusBadge dot` and mint-deep view-all links, plus 3 quick-action cards with hover lift.
- **Catalog Management (`ProductsListPage.tsx`, `ProductFormPage.tsx`, `CategoriesPage.tsx`, `BrandsPage.tsx`)**:
  - `ProductsListPage`: count subtitle, `h-10` URL-synced filter bar (`shadow-soft`), edit + `DropdownMenu` row actions, sticky `bg-lumex-graphite` bulk action bar.
  - `ProductFormPage`: `lg:grid-cols-[1fr_360px]` layout, `LineAccent` section headers, `FieldWrapper` fields, auto-slug helper (`slugAuto`), sticky right sidebar, header Save button + mobile sticky bar, `SparkSpinner`.
  - `CategoriesPage` & `BrandsPage`: denser tree rows with mint drag highlight (`CategoriesPage`), `48×48` brand logo previews with mint-soft monogram initials fallback (`BrandsPage`), and `FieldWrapper` modal forms.
- **Orders & Operations (`OrdersListPage.tsx`, `OrderDetailPage.tsx`, `CouponsPage.tsx`, `UsersPage.tsx`, `SettingsPage.tsx`, `AdminLoginPage.tsx`)**:
  - `OrdersListPage`: horizontal status tabs with count badges, inline `StatusDropdown` respecting `ORDER_TRANSITIONS`, mint-deep ID links, sticky `bg-lumex-graphite` bulk status bar.
  - `OrderDetailPage`: `lg:grid-cols-[2fr_1fr]` layout, product thumbnail + SKU resolution via `useAdminProducts`, mint-deep discount line & `text-price-lg` total, `tel:` link, sticky sidebar (`OrderTimeline`, status card, saved-at note timestamp, danger zone cancel).
  - `CouponsPage`: active-only switch (`filterActiveOnly`), click-to-copy mono coupon code (`copiedToast`), mint-soft `percent` / sand `fixed` badges, usage limit tooltip, radio-group type modal.
  - `UsersPage`, `SettingsPage`, `AdminLoginPage`: mint-soft initials avatars, `bg-lumex-warning/10` store status banner + `LineAccent` settings cards, and `bg-lumex-sand` + `GrainOverlay` admin login card (`max-w-[440px]`).

---

## Part 2 — Customer Account & Public Auth (Spacious, Editorial)
- **Account Shell (`AccountLayout.tsx`)**:
  - Open editorial header with `account.eyebrow` (`text-eyebrow uppercase text-lumex-mint-deep`), `text-h2 sm:text-h1` greeting, `text-lead` email, and conditional non-customer role badge.
  - Desktop `260px` sticky sidebar with animated mint left indicator; mobile horizontal underline tabs with `border-lumex-mint` active state.
- **Account Pages (`ProfilePage.tsx`, `OrdersPage.tsx`, `OrderDetailPage.tsx`, `AddressesPage.tsx`, `PasswordPage.tsx`)**:
  - `ProfilePage`: `LineAccent` header, `FieldWrapper` fields, readonly email with `Lock` icon, `Button loading={...}`, and 4 calm `bg-lumex-sand` summary stat cards.
  - `account/OrdersPage`: URL-synced (`?status=`) horizontal mint underline tabs with counts, card-based order list (`shadow-card` → `hover:shadow-hover`) with `64×64` first-item thumbnails (`useProducts`), `StatusBadge dot`, and mint-deep detail links.
  - `account/OrderDetailPage`: breadcrumbs + mint-deep back link, `StatusBadge dot`, `OrderTimeline`, item thumbnails + SKUs, mint-deep discount & accented total separator, side-by-side delivery/payment cards, and `SparkSpinner` cancel modal.
  - `AddressesPage`: `md:grid-cols-2` address cards with mint-soft default badge, mint preset chips and focus rings inside `AddressFormDialog`.
  - `PasswordPage`: `max-w-[560px]` card, `LineAccent`, `FieldWrapper` + `PasswordStrengthHint` (mint/success strength bar), full-width submit button, and `sessionsNote` caption.
- **Public Auth (`LoginPage.tsx`, `RegisterPage.tsx`, `ForgotPasswordPage.tsx`)**:
  - Centered `max-w-[440px]` card (`rounded-xl shadow-card p-6 sm:p-8`) on `bg-lumex-sand` with `<GrainOverlay />`, `<Logo size="lg" />`, `FieldWrapper` inputs, mint-deep links, `bg-lumex-mint-soft` dev demo hint, and semantic error/success alerts.

---

## New & Refined Components
- **New**: `src/components/admin/AdminBreadcrumb.tsx`, `src/components/admin/StatusDropdown.tsx`.
- **Refined**: `AdminPageHeader`, `StatusBadge` (`dot` prop & semantic dot colors), `StatsCard`, `DataTable`, `TablePagination`, `EmptyStateAdmin`, `ConfirmDialog`, `SpecEditor`, `ImageUploader`, `PasswordStrengthHint`, `ActiveFilterChips`, and UI primitives (`button`, `badge`, `input`, `switch`, `textarea`, `sonner`) stripped of all legacy `lumex-amber` / `#E8A33D` references.

---

## Contrast & Accessibility Decisions
- **Mint Text Contrast**: `#6BAF6B` (`lumex-mint`) is reserved for fills, borders, focus rings, and indicator bars; all small text, links, and icons use `text-lumex-mint-deep` (`#3F7A3F`, ≥4.5:1 on white/sand/mint-soft).
- **Primary Button Contrast**: `bg-lumex-mint` / `bg-lumex-mint-grad` uses `text-lumex-graphite` (`#1F1F1D`) for high legibility.
- **Semantic Order Status Badges**: `new` uses `bg-lumex-mint-soft text-lumex-mint-deep`, while `confirmed` (`#255975`), `shipped` (`#924D03`), `delivered` (`#2E6B49`), and `cancelled` (`#8A2B22`) use darkened semantic foregrounds on 15% tinted backgrounds.
- **Motion & Semantics**: All motion components respect `useLumexReducedMotion()` (`prefers-reduced-motion`); `FieldWrapper` pairs `<Label htmlFor>` with `role="alert"` validation errors; single `<PageTransition>` in `PublicLayout.tsx` avoids double opacity transitions across account sub-routes.

---

## Deviations & Implementation Notes
- Added `ORDER_TRANSITIONS` export to `src/lib/constants.ts` (matching `ALLOWED_ORDER_TRANSITIONS` in `src/services/mockApi.ts`) so `StatusDropdown` and `admin/OrderDetailPage` share validated status transitions without modifying `mockApi.ts`.
- Public storefront pages remain visually unchanged; `ActiveFilterChips.tsx` had leftover `lumex-amber` hover/focus classes replaced with `lumex-mint` for token completeness.

---

## Performance & Verification Report
- **Baseline Main JS Bundle (Phase 7B)**: `387.59 kB` raw / `107.06 kB` gzip
- **Current Main JS Bundle (Phase 7C)**: `390.17 kB` raw / `108.01 kB` gzip (`+2.58 kB` / `+0.67%` raw, `+0.95 kB` / `+0.89%` gzip — well within the ≤ 10% budget)
- **Checks**:
  - `grep -rnE 'amber|E8A33D' src` → 0 matches
  - `grep -riE 'aura|պրոգործիք|progorcik|սանտեխնիկ|ծորակ|խողովակ' src` → 0 matches
  - `npx tsc --noEmit` → passed (0 errors)
  - `npm run build` → passed (`✓ built in 1.68s`)
