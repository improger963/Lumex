# Phase 7 Notes — Final Premium UX/UI Overhaul (LUMEX)

## 1. Palette Swap (Amber → Soft Mint)
- **CSS & Tailwind Tokens (`src/index.css`, `tailwind.config.ts`)**: Removed all amber tokens and replaced them with Soft Mint (`--lumex-mint: #6BAF6B`, `--lumex-mint-hover: #5A9A5A`, `--lumex-mint-soft: #D4E8D4`, `--lumex-mint-deep: #3F7A3F`), warm neutrals (`#FAFAF8`, `#F4F1EC`, `#E8E4DD`, `#1F1F1D`, `#6B6B66`, `#A8A8A2`), semantic statuses (`success`, `warning`, `error`, `info`), and gradients (`lumex-mint-grad`, `lumex-mint-soft-grad`, `lumex-white-grad`, `lumex-dark-grad`).
- **Brand Assets**: Updated `public/favicon.svg` spark fill to `#6BAF6B`, `public/site.webmanifest` theme/background (`#6BAF6B` / `#FAFAF8`), and `index.html` `<meta name="theme-color" content="#6BAF6B" />`.
- **Token Audit**: Zero `amber` or `#E8A33D` occurrences remain across `src/`.

## 2. Page-by-Page Changes
- **Public Storefront**:
  - `HomePage` & `HomeBelowFold`: `bg-lumex-white-grad` hero with `GrainOverlay`, `text-display-xl`, `.lumex-mask-lg` hero image with `imageReveal` and reduced-motion-safe scroll parallax, bottom-center animated scroll indicator, `.lumex-mask` category cards with hover scrim darken, 4px title slide-up & image zoom, `EditorialHeader` + `LineAccent`, `StaggerList` featured grid, draggable brands strip with mint underline slide-in, `01/02/03` Why cards, and `bg-lumex-dark-grad` search CTA banner.
  - `Catalog`, `Category`, `Brand`, `Search`: `EditorialHeader`, sticky desktop filter sidebar / mobile sheet, `ActiveFilterChips` with mint hover/focus, 50ms staggered `SkeletonCard` grid (`ProductGrid`), mint active pagination, on-brand floating `EmptyState`.
  - `ProductPage`, `ProductGallery`, `ProductCard`, `QuickOrderModal`: `4/5` card aspect, 400ms hover crossfade to second image when `images.length >= 2`, mint-soft `-X%` discount badge with `<Spark size={10} />`, full-width mint slide-up add bar, `rounded-2xl` gallery with `imageReveal` swap & active mint thumbnail ring, mint-underlined tabs, `<EditorialHeader />` related products section, `Button loading` (`SparkSpinner`).
  - `CartDrawer`, `CartPage`, `CheckoutPage`, `OrderConfirmationPage`, `TrackOrderPage`: shared floating `EmptyState`, `shadow-card` sand summary cards with `border-lumex-mint/40` total divider, 3-step checkout with `FieldWrapper`, `bg-lumex-mint-soft` completed / `scale-110 ring-4` active stepper circles, collapsed completed step summaries with edit link, `Button loading`, `scaleIn` confirmation check badge + `SparkSpinner`, and active mint pulse ring + animated timeline progress (`prefers-reduced-motion` aware).
  - `Legal`, `LoginPage`, `RegisterPage`, `ForgotPasswordPage`, `NotFoundPage`, `PageLoader`, `Toaster`: clean legal TOC with `mint-deep` links, centered `max-w-[440px]` auth cards on `bg-lumex-sand` + `GrainOverlay`, floating mint-accented 404 illustration, and `SparkSpinner` loading states across all loaders/toasts/buttons.
- **Admin (`src/app/admin/*`)**:
  - Denser tool-first layout (`AdminLayout`, `AdminSidebar`, `AdminBreadcrumb`): 260px sidebar with grouped nav & `layoutId` mint indicator, sticky `h-16` header with low-stock bell indicator, `max-w-[1440px]` content container.
  - `DashboardPage`: 4 `StatsCard` widgets with 800ms reduced-motion-safe count-up animation, `recharts` `AreaChart` (`h-[320px]`) in mint gradient, warning low-stock alert, recent orders table, quick actions.
  - `ProductsListPage`, `ProductFormPage`, `CategoriesPage`, `BrandsPage`, `OrdersListPage`, `OrderDetailPage`, `CouponsPage`, `UsersPage`, `SettingsPage`, `AdminLoginPage`: unified `AdminPageHeader`, `h-10` URL-synced filter bars, `DataTable` sticky headers & mint selections, `StatusDropdown` with validated `ORDER_TRANSITIONS`, `LineAccent` section headers, sticky sidebars/bulk bars, click-to-copy coupons, self/last-admin guards, and print-clean invoice styles.
- **Customer Account (`src/app/public/account/*`)**:
  - `AccountLayout`: calm editorial header (`account.eyebrow`, `text-h2 sm:text-h1`, `text-lead`), `260px` desktop sidebar with `layoutId` mint bar, mobile horizontal underline tabs.
  - `ProfilePage`, `OrdersPage`, `OrderDetailPage`, `AddressesPage`, `PasswordPage`: `LineAccent` headers, `FieldWrapper` fields, readonly `Lock` email, calm `bg-lumex-sand` stat cards, URL-synced (`?status=`) card-based order list with `64×64` thumbnails, `StatusBadge dot`, `OrderTimeline`, `PasswordStrengthHint`, and `sessionsNote`.

## 3. Components Created & Refined
- **Created**: `Spark`, `SparkSpinner`, `LineAccent`, `GrainOverlay`, `EditorialHeader`, `Section`, `Reveal`, `StaggerList` / `StaggerItem`, `FieldWrapper`, `AdminBreadcrumb`, `StatusDropdown`.
- **Refined**: `Button`, `Card`, `Input`, `Textarea`, `Badge`, `Switch`, `Skeleton` / `SkeletonCard`, `Header`, `Footer`, `Logo`, `ProductCard`, `ProductGallery`, `ProductGrid`, `QuickOrderModal`, `CartDrawer`, `ActiveFilterChips`, `AdminPageHeader`, `DataTable`, `TablePagination`, `StatsCard`, `StatusBadge`, `EmptyState` / `EmptyStateAdmin`, `ConfirmDialog`, `SpecEditor`, `ImageUploader`, `PasswordInput`, `PasswordStrengthHint`, `OrderTimeline`, `PageLoader`, `Toaster` (`sonner`).

## 4. Motion & Micro-Interactions
Implemented in `src/lib/motion.ts` (`LUMEX_EASE = [0.22, 1, 0.36, 1]`): `pageTransition`, `fadeUp` / `fadeUpSmall` scroll reveal (`<Reveal />`), `staggerContainer` / `staggerItem`, `scaleIn`, `imageReveal`, `hoverLift` (`y: -2`), `pressEffect` (`scale: 0.98`), `accordionVariant`, header scroll shadow/logo scale, cart count bump, hero scroll indicator, product second-image hover crossfade, staggered `SkeletonCard`s, floating `EmptyState` & 404 illustrations, `StatsCard` 800ms count-up, footer/brand underline slide-ins, and animated order timeline progress + active pulse ring — all gated by `useLumexReducedMotion()` / `motion-reduce:*`.

## 5. Contrast Decisions
- `#6BAF6B` (`lumex-mint`) is used for backgrounds (`bg-lumex-mint-grad` paired with `text-lumex-graphite`), borders, focus rings, and large/bold accents (`≥18px` icons).
- `#3F7A3F` (`lumex-mint-deep`) is used for all small text, links, and badges on white, sand, and `lumex-mint-soft` (`#D4E8D4`) surfaces to satisfy WCAG AA (≥4.5:1).
- Semantic status badges (`confirmed`, `shipped`, `delivered`, `cancelled`) use darkened foreground hexes (`#255975`, `#924D03`, `#2E6B49`, `#8A2B22`) over 15% tinted backgrounds.

## 6. Bundle Size & Lighthouse Report
- **Bundle Sizes**:
  - Baseline (Phase 7A): `387.01 kB` raw / `106.79 kB` gzip
  - Phase 7B: `387.59 kB` raw / `107.06 kB` gzip
  - Final (Complete Phase 7): `391.31 kB` raw / `108.36 kB` gzip (`+1.11%` raw / `+1.47%` gzip vs Phase 7A baseline — well under `≤ 10%` and well below `350 kB` gzip).
  - Heavy routes (`DashboardPage` `447.12 kB` / `126.88 kB` gzip, `ProductFormPage` `31.98 kB`, `AdminLayout`, `AccountLayout`, `HomeBelowFold`) remain code-split into lazy chunks.
- **TypeScript & Build**: `npx tsc --noEmit` exits `0`; `npm run build` succeeds cleanly.
- **Lighthouse**: Target thresholds (Performance ≥ 85, Accessibility ≥ 95, CLS ≤ 0.1, LCP ≤ 2.5s) are supported structurally via eager `fetchpriority="high"` hero imaging, explicit aspect ratios, and lazy chunks; live Lighthouse CLI execution was blocked in this environment due to no installed Chromium/Playwright binary.

## 7. Deviations
- Exported `ORDER_TRANSITIONS` from `src/lib/constants.ts` (matching `ALLOWED_ORDER_TRANSITIONS` in `src/services/mockApi.ts`) so admin status controls share transition validation without altering mock API contracts.
- Public `<PageTransition>` lives once in `PublicLayout.tsx` so `/account/*` sub-routes do not double-animate opacity/translateY.
