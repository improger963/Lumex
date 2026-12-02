# Phase 1.5 Notes — LUMEX Brand & Design System Retrofit

## 1. Design Token Summary (`src/index.css` & `tailwind.config.ts`)
- **Palette**:
  - Surfaces: `--lumex-white` (`#FAFAF8`), `--lumex-sand` (`#F4F1EC`), `--lumex-mist` (`#E8E4DD`)
  - Text: `--lumex-graphite` (`#1F1F1D`), `--lumex-stone` (`#6B6B66`), `--lumex-silver` (`#A8A8A2`)
  - Brand Accent: `--lumex-amber` (`#E8A33D`), `--lumex-amber-hover` (`#D4902E`), `--lumex-amber-soft` (`#FBEFD9`)
  - Semantic Status (status only): `--lumex-success` (`#4A9B6E`), `--lumex-warning` (`#D97706`), `--lumex-error` (`#C4453A`), `--lumex-info` (`#3B7EA1`)
- **Typography**:
  - Headings: `Manrope` (600/700/800) with `-0.02em` tracking (`Noto Sans Armenian` fallback)
  - Body: `Inter` (400/500) at `16px` / `1.6` line-height (`Noto Sans Armenian` fallback)
  - Monospace (prices, SKU, order IDs): `JetBrains Mono` (500)
  - Type scale utilities: `text-display`, `text-h1`, `text-h2`, `text-h3`, `text-body`, `text-small`, `text-caption`
- **Shape & Elevation**:
  - Radii: `sm` (`8px`), `md` (`12px` default), `lg` (`16px`), `xl` (`24px`), `pill` (`999px`)
  - Shadows: `shadow-soft`, `shadow-card`, `shadow-hover`
  - Container max-width: `1280px` (`px-4 sm:px-6`)
- **shadcn/ui Overrides (`src/components/ui/*`)**:
  - `Button` default: amber background, graphite text, `md` radius, hover lift + `amber-hover`
  - `Input`: white background, mist border, amber focus ring
  - `Badge`: `amber-soft` background + `amber-hover` text (`status` variant for solid amber)
  - `Card`: `rounded-lg`, `shadow-card`, hover lift + `shadow-hover`
  - `Dialog` & `Sheet`: white surface, `shadow-card`, `rounded-lg`
  - `Skeleton`: `lumex-sand` surface with `.lumex-shimmer` gradient animation
  - `Sonner`: white toast surface, `shadow-card`, `lumex-mist` border

## 2. Logo Usage (`src/components/layout/Logo.tsx`)
- Renders `"LUMEX"` in `Manrope` 700 uppercase with `0.08em` tracking and a 4-point `--lumex-amber` SVG spark mark.
- Supports `size?: 'sm' | 'md' | 'lg'` and `variant?: 'dark' | 'light'`.
- Used in `Header`, `Footer`, `AdminSidebar`, `AdminLoginPage`, `PageLoader` (seeding loader), and `NotFoundPage`.

## 3. Motion System (`src/lib/motion.ts` & Helpers)
- Durations: `micro: 0.18s`, `standard: 0.3s`, `page: 0.3s`, easing `[0.22, 1, 0.36, 1]`.
- Variants: `fadeIn`, `fadeUp` (`y: 12`), `staggerContainer` (`staggerChildren: 0.05`), `staggerItem`, `scaleIn` (`0.96 -> 1`), `slideInRight`, `slideInBottom`, `pageTransition` (`opacity: 0 -> 1`, `200ms`).
- `prefers-reduced-motion` enforced globally via `<MotionConfig reducedMotion="user">` in `src/providers.tsx` and `useLumexVariants` / `getTransition` in `src/lib/motion.ts`.
- Components: `PageTransition.tsx`, `StaggerList.tsx`, header nav `layoutId` underline, admin sidebar `layoutId` active bar, and header cart count bump (`prevCountRef` always updated).

## 4. Seed Version Bump (`src/services/db.ts` & `src/services/seed.ts`)
- Renamed IndexedDB database to `lumex_db` and bumped `CURRENT_SEED_VERSION = 2` in `meta.seedVersion`.
- Re-seeds automatically when `seedVersion < 2`, clearing legacy stores and populating `@lumex.am` accounts (`admin@lumex.am`, `manager@lumex.am`, `customer1..8@lumex.am`) and `800x800` product image seeds.

## 5. i18n Key Additions (`src/lib/i18n.ts`)
- Added/updated: `brand.name`, `brand.tagline`, `brand.taglineEn`, `brand.about`, `common.brandName`, `admin.sidebar.*`, `pages.homeHeroTitle`, `pages.homeHeroSubtitle`, `pages.homeHeroCta`, `footer.paymentsLabel`, `auth.demoHint` (`Demo: admin@lumex.am / admin123`).
- Storage key updated to `lumex_lang` (and Zustand persist keys updated to `lumex_auth` and `lumex_cart`).

## 6. Changes vs. Phase 1
- Retrofitted brand identity, color/type/elevation tokens, shadcn UI component skins, header/footer/admin layouts, placeholder polish, and seed emails without altering the mock API contract, router paths, Zustand store APIs, or TanStack Query hook signatures.
