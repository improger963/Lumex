# LUMEX — Modern SaaS-Style Redesign Notes

## Step 0 — Root-Cause Diagnosis (Why Earlier Restyles Failed to Propagate)
1. **Unconsumed Theme Overrides**: Prior design rules defined editorial CSS custom properties, yet individual storefront and admin components bypassed them with hardcoded Tailwind utility classes (`rounded-xs`, `rounded-sm`, `rounded-md`, `rounded-lg`, `bg-gray-*`, `text-slate-*`, `alabaster-*`, `obsidian-950`, `accent-brass`, and inline `#hex` values).
2. **Typography Drift**: Headings and editorial accents relied on `font-serif` / `lumex-editorial-serif` rules alongside unstandardized scale sizes rather than a single clean geometric sans system.
3. **Tailwind v4 `@theme inline` Sync**: Custom tokens needed to be mapped cleanly across `src/index.css` (`@theme inline` + `:root`) and `tailwind.config.ts`, with every primitive in `src/components/ui/*` and every route in `src/app/*` migrated to consume the semantic tokens directly.

---

## Step 1 — Updated SaaS Design Tokens (`DESIGN_SYSTEM.md`, `src/index.css`, `tailwind.config.ts`)
- **Surface & Border Palette**:
  - Page canvas `bg-bg-page` (`#F7F8F6`), pure elevated surface `bg-surface` (`#FFFFFF`), subtle muted surface `bg-surface-muted` (`#F1F4F1`).
  - Hairline borders `border-border-subtle` (`#E4E9E5`) and control borders `border-border-strong` (`#CBD4CE`).
- **Sage Emerald Primary & Dark Accent Restraint**:
  - `emerald-600` (`#1F9D6B`), `emerald-700` (`#178358`), `emerald-800` (`#126946`), `emerald-500` (`#2BB87E`), `emerald-100` (`#CFEDDF`), `emerald-50` (`#E8F6EF`).
  - `obsidian-900` (`#0E1512`) restricted strictly to the **Footer** and **1 Home CTA band**; Header, Hero, Cards, Drawers, and Admin Sidebar remain bright, light, and airy.
- **Typography**:
  - Single modern sans across UI and headings: **Manrope** (headings 700/800 at `-0.02em` tracking; body 400/500) with **Noto Sans Armenian** fallback verified for Armenian (`hy`) and Cyrillic (`ru`) glyph coverage.
  - All pricing displays (`text-price`, `text-price-lg`) rendered in Manrope with `tabular-nums`.
  - **JetBrains Mono** (`font-mono`) restricted strictly to `SKU`, `internalCode`, order IDs (`ORD-#####`), and shortcut hints (`⌘K`).
- **Strict Radii & 3-Level Diffused Shadows**:
  - Radii: `rounded-control` (`12px`), `rounded-card` (`20px`), `rounded-hero` (`28px`), and `rounded-full` (`9999px`).
  - Shadows: `shadow-1`, `shadow-2`, `shadow-3`.

---

## Step 2 — Scope of Visual Updates (Zero Logic Changes)
- **Design Primitives (`src/components/ui/*`, `src/lib/chartTheme.ts`, `src/lib/motion.ts`)**: Replaced sharp editorial radii and brass accents with `rounded-control`/`rounded-card`/`rounded-hero`/`rounded-full` primitives, crisp soft-diffused shadows, SaaS Recharts styling, and `prefers-reduced-motion` compliance.
- **Navigation & Storefront (`src/components/layout/*`, `src/components/storefront/*`, `src/app/public/*`)**:
  - Sticky light `Header` with pill search + `⌘K` shortcut chip, clean `Footer` (`obsidian-900`), airy `HomePage` with radial emerald hero glow and single `obsidian-900` contractor CTA band.
  - Updated `CatalogPage`, `ProductPage`, `CartPage`, `CheckoutPage`, `BrandsPage`, `ContactPage`, `ComparePage`, `OrderTrackingPage`, `Auth` pages, and `Account/*` sub-routes.
- **Admin Console (`src/app/admin/*`, `src/components/admin/*`)**:
  - Light `AdminSidebar` (`emerald-50` active pills), `DashboardPage` (refined `xl:grid-cols-3 2xl:grid-cols-6` KPI layout for 1280px breathing room), `ProductsListPage`, `ProductFormPage` (Pricing + Cost/Markup + Discount cards), `DiscountsPage`, `OrdersListPage`, `OrderDetailPage`, `CategoriesPage`, `BrandsPage`, `CouponsPage`, `UsersPage`, `SettingsPage`, `InventoryPage`, `ModerationPage`, `PromoRulesPage`, `AuditLogPage`, and `BackupPage`.

---

## Step 3 — Verification & Visual Diff Summary
- **Visual Captures**: Saved in `docs/restyle/before/` and `docs/restyle/after/` (`home`, `catalog`, `product`, `cart`, `checkout`, and `admin` at `1280px` and `375px` — 12 screenshots per set).
- **Visual Polish Applied After Screenshot Inspection**:
  - Adjusted `DashboardPage` KPI grid to `xl:grid-cols-3 2xl:grid-cols-6` to prevent cramped numeric cards at `1280px`.
  - Added `gap-4` and right alignment on `CartPage` free-shipping/fee summary rows to prevent label collision.
  - Refined `AdminLayout` mobile topbar title sizing (`text-base sm:text-xl`).
- **Automated Checks**:
  - Legacy token grep across `src/app` & `src/components`: **0 matches** (`rounded-xs/sm/md/lg`, `bg-gray-*`, `text-slate-*`, `font-serif`, `alabaster-*`, `obsidian-950`, `accent-brass`, inline `#hex`).
  - `tsc --noEmit` (`npm run lint`) & Vite production build (`npm run build`): **PASSED** (0 errors).
  - Unit & integration suite (`npm test`): **4 test files, 17/17 tests PASSED**.
  - End-to-end storefront & admin flow (`npm run test:e2e`): **8/8 assertions PASSED** (0 page/console errors, 0 overflow).
  - Multi-viewport bilingual audit (`375`, `768`, `1280`, `1536` across `hy` and `ru` + `prefers-reduced-motion: reduce`): **0 console/page errors, 0 horizontal overflows**, `Manrope`, `Noto Sans Armenian`, and `JetBrains Mono` loaded cleanly.
