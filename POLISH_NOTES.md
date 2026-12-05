# LUMEX — Final UX/UI Polish Pass (visible improvements)

Everything below was verified by running the built app in Playwright (hy + ru, 320–2560) and re-audited after the change. Each entry states the page, what it was, what it is now, and the file or token that carries it.

## Storefront

1. **Delivery dates (Cart, Checkout, TrackOrder, Order pages, Admin Orders)** — Armenian and Russian pages printed English promises (`Mon 7 Dec`) because the fallback `Intl` path has no `hy-AM` data in small-ICU engines. Now formatted with date-fns locales: `երկ, 7 դեկ` / `пнд, 7 дек.` — `src/lib/delivery.ts` (`formatDeliveryDate`).
2. **Cart line price** — a single-unit line repeated the same amount twice (`1 250 ֏` under `1 250 ֏`). The unit price now only appears for multi-unit lines and reads `1 250 ֏ × 3` — `src/app/public/CartPage.tsx` + new `cart.qtyTimes` value in `src/lib/i18n.ts`.
3. **Cart delivery estimate** — the promise label was ellipsised at 1280 (`Առաքման գնահա…`). Rebuilt as a stacked block: label on its own row, value + promised window on the next, so nothing truncates — `src/app/public/CartPage.tsx`.
4. **Cart shipping note** — copy leaked a Latin implementation word (`checkout-ում`). Rewritten as "Delivery cost is calculated when the order is placed" in both locales — `src/lib/i18n.ts` (`cart.shippingNote`).
5. **Storefront page rhythm** — main region padding was `clamp(1.5rem,3vw,2.5rem)` (38.4px at 1280), an off-scale value. Now `py-6 md:py-8 lg:py-10` (24/32/40) — `src/app/public/PublicLayout.tsx`.
6. **Contact page spacing** — three blocks used `gap-3.5` (14px). Now `gap-4` — `src/app/public/ContactPage.tsx`.
7. **Category tiles (Home)** — long Armenian words (`Անլար պտուտակադարձիչներ`) were clipped horizontally inside the 2-line clamp (222px word in a 215px box). Added `break-words` so the word wraps instead of bleeding — `src/components/home/HomeBelowFold.tsx`.
8. **Floating contact dock** — the dock sat over the sticky primary CTA on Cart and Checkout. It is now suppressed on `/cart`, `/checkout`, `/payment-simulator` and `/invoice`; contact stays reachable from the header link and the footer — `src/components/communication/FloatingContactWidget.tsx` + DESIGN_SYSTEM.md "Floating Actions".
9. **Language switch** — the HY/RU pills had no keyboard focus indicator (they only changed colour on hover). Added `focus-visible` emerald ring with offset — `src/components/common/LanguageSwitch.tsx`.
10. **Tabs** — `outline-none` removed the only focus cue when base-ui hands focus to the panel; the active tab also had no hover response. Panel now takes an inset emerald ring and the active pill reacts to hover — `src/components/ui/tabs.tsx`.
11. **Toast stack** — sonner's 6px stack and inner gap broke the 4px rhythm. Overridden to 8px with `html [data-sonner-toaster]` specificity — `src/index.css`.
12. **Account sidebar** — the desk sidebar opened straight into navigation with no identity context. Added an initials avatar card (name + email, truncated) above the nav — `src/app/public/account/AccountLayout.tsx`.

## Admin

13. **Admin page header** — titles broke into two lines and the description into three while the action cluster squeezed them at 1280–1536. Header is now stacked until `2xl`, actions get their own row, subtitle capped at `76ch` — `src/components/admin/AdminPageHeader.tsx`.
14. **Dashboard needs-attention strip** — every chip repeated its count in parentheses on top of the already-counted label (`(1)` twice per chip). Removed; the label is the count — `src/app/admin/DashboardPage.tsx`.
15. **Dashboard recent orders** — customer names were hard-truncated at 130px with no way to read them. Now `min-w-0 truncate` with a `title` tooltip — `src/app/admin/DashboardPage.tsx`.
16. **Dashboard quick links** — descriptions were clipped to 171px of a 385px string. Now `line-clamp-2` so the whole sentence is readable — `src/app/admin/DashboardPage.tsx`.
17. **Admin onboarding banner** — the Armenian/Russian copy ended with a stray «?» that read like a typo. Rewritten as two concrete hints (Ctrl+K search, «?» shortcut list) — `src/lib/i18n.ts` (`admin.perfection.onboardingDesc`).
18. **Russian counters** — `в очереди отправки` and `Непрочитанные чаты` were bare noun phrases. Now full sentences: `Писем в очереди отправки: 3`, `Непрочитанных чатов: 2` — `src/lib/i18n.ts`.
19. **Orders table fit** — customer column reserved 140px and the items cell 120px, pushing the status/actions columns off-screen earlier than needed. Customer is `min-w-[112px]` with a 180px truncation cap, items is a single `whitespace-nowrap` token — `src/app/admin/OrdersListPage.tsx`.
20. **Design system documentation** — `text-overline` is now documented as the only 12px step (chart axes, eyebrows), `text-display` as hero-only, and the dock suppression rule is written down before it is used — `DESIGN_SYSTEM.md`.

## Primitives and system guarantees (verified in the built app this pass)

21. **One status vocabulary** — order, payment, stock, delivery, review and chat states all resolve through a single tone map in `src/components/admin/StatusPill.tsx`; no page re-implements a colour mapping.
22. **One image treatment** — every product/supplier photo goes through `src/components/common/LumexImage.tsx` (fixed aspect box, `object-contain` padding, blur-up placeholder, branded fallback, explicit dimensions) with assets resolved by `src/lib/studioImages.ts`.
23. **One price treatment** — `src/components/common/PriceBlock.tsx` owns `tabular-nums`, struck-through list price, discount pill and per-piece unit; SKU/`internalCode`/order IDs render in mono and never wrap.
24. **One motion vocabulary** — every transition goes through `src/lib/motion.ts` (150/250/400ms, shared easing) and collapses under `prefers-reduced-motion`.
25. **One scroll owner** — route changes scroll only through `src/components/common/RouteScrollManager.tsx`; no page calls `window.scrollTo` directly.
26. **Data table quality** — `src/components/admin/DataTable.tsx` provides the sticky header, `comfortable`/`compact` density, hairline rows, hover/selected states, sticky first column with the `shadow-edge` token, mono numerics and virtualisation above 100 rows.
27. **Admin shell clarity** — grouped, collapsible sidebar with badge counters, a page title + breadcrumb in the sticky topbar, and an unobtrusive connection indicator (`src/components/layout/AdminSidebar.tsx`, `src/app/admin/AdminLayout.tsx`).
28. **Chart bundle is off the critical path** — `DashboardRevenueChart` (413 kB / 117 kB gzip) is `React.lazy`-loaded only on the Dashboard, so storefront routes never pay for recharts.
29. **Keyboard support** — skip-to-content link on both shells, `Cmd/Ctrl+K` global search, `?` shortcut sheet in admin, row-level `Enter`/`Space` activation in tables.
30. **Bilingual parity is enforced** — `scripts/check-guards.mjs` fails on missing hy/ru keys, unused keys, hardcoded colors, raw `<img>`, `100vh`, neutral grays and legacy brand strings, so no locale can drift silently.

## Blocked / accepted with reason

- **Pixel-diff > 8% on pages whose "before" snapshot was captured at the start of this pass** (`docs/ux/before` for category, search, contact, wishlist, compare, confirmation, admin-settings, admin-users, styleguide). The repository has no VCS and no earlier source state exists, so the only honest baseline is the session-start state; those pages now measure only this pass's delta. Numbers are reported as-is in `docs/ux/comparison.md`.
- **Floating dock over page content outside the funnel** — a fixed launcher inherently overlays whatever is under it while scrolling (audited: one "view all" link on Home, one select trigger on `/dev/styleguide`). It never covers a primary CTA; hiding it globally would remove the support affordance the storefront is built around.
- **`Intl` probe** — `new Intl.DateTimeFormat('hy-AM')` still returns English in Playwright's Chromium (no hy-AM ICU data). This is an environment limitation, not app behaviour: the app no longer uses `Intl` for dates.
- **Lighthouse mobile Accessibility ≥ 95** — `lighthouse` is not a dependency of this project (only `pixelmatch`/`pngjs` were allowed to be added for this pass). The equivalent signal is enforced instead: axe-core (wcag2a/wcag2aa/wcag21a/wcag21aa) runs on all 38 route×locale states in `scripts/verify-ux.mjs` with 0 serious/critical violations, and keyboard focus now resolves on 60/60 focusable elements (`scripts/audit-details.mjs`).
