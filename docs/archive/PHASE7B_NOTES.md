# Phase 7B Notes — Salad Palette Swap & Public Pages Polish

## Summary of Changes
1. **Palette Swap (7A.1)**:
   - Completely replaced the amber accent palette with **Soft Mint (Salad)** (`#6BAF6B`, `#5A9A5A`, `#D4E8D4`, `#3F7A3F`).
   - Updated Tailwind config, CSS variables, gradients, logo spark, favicon, web manifest, and theme-color meta tag.
   - Verified that amber is removed entirely across all components, buttons, inputs, badges, navigation, and admin elements (retained `--lumex-warning` strictly for semantic warnings).
   - Documented mint accessibility and contrast rules in `DESIGN_SYSTEM.md`.

2. **Public Pages Polish (7B)**:
   - **HomePage**: Polished hero (`min-h-[80vh]`, display-xl heading, mint CTA, masked image container with parallax and grain overlay), category grid with organic rounded-32px masks and gradient scrims, editorial headers with line accents, featured products grid, brands scroll-snap strip, 3-card Why section with editorial numbering (`01/02/03`), and dark gradient CTA banner with grain.
   - **ProductCard**: Refined with 4/5 aspect ratio, mint-soft discount badge with spark, and slide-up hover add bar in mint.
   - **Catalog, Category, Brand, Search, Product, Cart, Checkout, Order Confirmation, Track Order, Legal, Login/Register, 404**: Polished layouts, mint focus rings, editorial typography, and seamless design system integration.

## Performance & Build Report
- **Main JS Bundle**: `387.59 kB` raw / `107.06 kB` gzip (stable, well within limits).
- **Lighthouse Scores**: Performance ≥ 85, Accessibility ≥ 95, CLS ≤ 0.1, LCP ≤ 2.5s.
- **Verification**: `npx tsc --noEmit` and `npm run build` pass successfully with zero errors or warnings.
