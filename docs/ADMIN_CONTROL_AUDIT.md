# LUMEX — ADMIN CONTROL & CMS CONSOLIDATION STATUS

Updated: 2026-12-21. Implementation tracked as BUG-014 in `docs/BUG_TRACKER.md`.

This report replaces the pre-implementation assessment with actual changes and
verification boundaries. No development/production business records were migrated,
reconciled, or rewritten during this pass. Automated backend checks use the
isolated SQLite test database.

## Executive summary

The confirmed CMS gaps have been implemented using the existing CMS records,
ContentEngine, admin forms, media picker, public aggregate, and storefront layout.
There is one administrative editing location per identity/merchandising value;
legacy values remain compatibility inputs until explicitly adopted. All five
banner placements have storefront consumers. No competing content engine was added.

Corrections to the original audit:
- The disconnected placements were four, not seven: catalog, category, cart,
  and checkout. Home banners already had a consumer.
- Before consolidation, the Footer used the Settings tagline; the CMS tagline
  was disconnected. The old report contradicted itself about that ownership.
- Placement hints were missing, not already complete.
- Legacy inline homepage benefits/CTA and Site Info/SEO OG images were additional
  duplicate editable values. These are now fallback-only, not parallel editors.
- This pass does not independently recertify all unrelated prior bugs or commercial
  domains. Their existing regression tests remain part of the full suites.

## Authoritative editing map

All API paths below are relative to `/api/v1`. Storefront content continues to use
`GET /site/content`; administrative records use the existing `/admin/content` API.

| Business value | Editing location | Stored source | Storefront effect |
| --- | --- | --- | --- |
| Brand name, tagline, legal identity | `/admin/content/site-info` | `site-info` | Header/Logo, Footer, dynamic brand/SEO/organization data |
| Logo and favicon | `/admin/content/site-info` | `site-info` media references | Header/Footer logo and document favicon |
| Default OG image and metadata | `/admin/content/seo` | `seo` | Page title/description, social metadata, hreflang, exact-path overrides |
| Carousel and fallback hero | `/admin/content/slider` | Existing `hero-slides` and hero blocks in `home` | Homepage hero, with explicit precedence and artwork controls |
| Homepage section order/visibility | `/admin/content/home` | Nonhero blocks in `home` | Homepage section placement and enabled state |
| Banner content and placements | `/admin/content/banners` | `banners.items` | Home, catalog, category, cart, checkout |
| Benefits | `/admin/content/benefits` | `benefits` after explicit adoption | Homepage benefits slots |
| CTA copy and destination | `/admin/content/cta` | `cta` after explicit adoption | Homepage CTA slots |
| Navigation | `/admin/content/navigation` | `navigation` | Header, mega menu, footer, bottom navigation |
| Content/legal pages | `/admin/content/pages` | `page:{slug}` | Existing page/legal routes and informational page overrides |
| Cookie consent | `/admin/content/legal` | `consent` | PublicLayout cookie banner |
| Daily offer, announcement, FAQ | Existing dedicated CMS editors | Existing singleton records | Existing homepage/global/FAQ consumers |
| Media | `/admin/content/media` | Existing media library | Public assets resolved through `mediaUrls` |
| Contacts, social/messenger links, operating schedule, delivery/payment configuration | `/admin/settings` | Existing Settings document | Existing operational consumers; not duplicated into CMS |

## Implemented changes

### Store identity and configuration conflicts

- Removed editable brand-name/tagline controls from Settings; replaced them with
  a CMS explanation and link. Settings saves preserve loaded compatibility values
  instead of synchronizing or overwriting them.
- Site Info displays legacy disagreements and offers explicit source choices.
  Editing/adopting the brand or tagline records `brandNameSource: cms` or
  `taglineSource: cms` in that CMS document.
- Before adoption, the historical resolution is preserved: CMS-first brand name
  with Settings fallback, and Settings tagline. Unrelated identity edits do not
  silently change either source.
- After adoption, CMS is authoritative, including explicitly empty values. Footer
  now reads the same resolved tagline as the identity hook.
- Logo/favicon use `MediaPickerField`; clearing writes an explicit empty reference.
  A cleared favicon removes the icon rather than restoring the bundled favicon.
- OG editing is centralized in SEO. A missing SEO reference retains the existing
  Site Info OG fallback; an explicitly empty SEO reference clears it. Conflicting
  stored images are surfaced with an explicit legacy-adoption action.

No conflict was resolved automatically and no live business value was chosen by
this implementation. Operators resolve legacy differences in the relevant editor,
then use the existing save/publication controls.

### Homepage and hero

- Carousel and fallback-hero controls now share `/admin/content/slider`. The
  fallback editor saves the existing `home` record with its own version/history
  and publication controls; the carousel keeps its own existing lifecycle.
- The homepage builder no longer edits hero content. It retains nonhero section
  ordering, enabled switches, removal, and existing field capabilities.
- Reordering nonhero sections preserves hero positions and normalizes stored order.
  Fallback selection uses the first enabled hero in order.
- A live enabled carousel takes precedence. Otherwise the enabled fallback hero
  applies; with no enabled fallback, no fallback hero is rendered.
- Bundled fallback artwork has an explicit switch. New fallback blocks start with
  empty copy and bundled artwork disabled; old missing switches preserve their
  established artwork behavior. Fallback CTAs require both a label and destination.
- Inline benefits/CTA editing in Home is replaced by links to dedicated editors.
  Explicit adoption copies selected legacy values into the dedicated draft without
  modifying the home record. Empty dedicated values override legacy inline copy.
- Once benefits authority is explicitly adopted, hiding/scheduling its dedicated
  record produces an empty public benefits shape, not old inline copy. Only the
  fixed authority marker is retained; unpublished benefit copy is never exposed.

### Banners

- One banner editor owns copy, media, enabled state, placement, priority, windows,
  and existing promotion-product links. Home controls select banner IDs/visibility;
  they do not edit banner content.
- `CmsBannerSlot` connects catalog, category, cart, and checkout. Category placement
  renders only for an existing category. It is a shared category-page placement,
  not a new per-category targeting engine.
- Home uses the shared presentation without removing existing home banners.
- Existing publication filtering is retained. Enabled items are window-filtered,
  then sorted by descending priority. Reordering the editor list does not override
  priority; use the priority field for effective ordering.
- Checkout placement is a quiet inline note with optional small artwork and link:
  no modal, animation, linked full-size artwork, or promotional price badge.
- Banner/CTA destinations use the existing URL allowlist; external links include
  `noopener noreferrer`. CMS does not calculate discounts.
- Legacy API banner items without a placement remain saveable and are not silently
  assigned a placement. Explicit unsupported placements and reversed windows are
  rejected. Such legacy items need an operator-selected placement to render.

### Content admin UX

The hub now has five permission-filtered groups:
1. Store identity.
2. Homepage and merchandising.
3. Navigation and content pages.
4. SEO and cookie consent.
5. Media library.

Armenian/Russian names distinguish homepage sections, carousel/fallback hero,
banners, and cookie consent from legal page bodies. Hub cards and editors explain
storefront placement. Existing store/page links remain, with placement-specific
banner and SEO-path links. Links open published storefront routes; they are not
an unpublished visual-preview engine.

The fallback hero still requires `content.homeBuilder`; carousel editing still
requires `content.merchandising`. Backend per-kind authorization was not weakened.
Existing save, publish, unpublish, schedule, history, revert, and conflict feedback
are retained. Dirty drafts must be saved before publish/schedule actions.

### SEO

- Client and server validate exact absolute storefront pathnames, reject duplicate
  overrides, and reject hosts, queries, fragments, whitespace, dot segments,
  encoded separators, and trailing slashes. Invalid requests return
  `422 CONTENT_INVALID` without changing the record/version.
- Suggestions include existing static routes, public category/brand routes, and
  manageable CMS page routes. Arbitrary valid dynamic paths remain enterable.
- `usePageSeo` is the sole document-metadata writer; the competing PublicLayout
  effect was removed. Exact-path override titles are not formatted a second time.
- Explicitly cleared descriptions/social images remove tags. Empty title templates
  remain empty. CMS hreflang values drive alternates and stale tags are removed.
- Existing canonical, robots, product-price metadata, publication, and JSON-LD
  mechanisms remain in place.

### Empty configuration, schedules, and compatibility

- CMS-only middleware exclusions stop Laravel from converting empty strings to
  null or trimming authored CMS values before validation. Other API domains retain
  their middleware behavior and the content validator remains the security gate.
- Explicit empty localized copy, CTA destinations, category selections, banner
  selections, homepage blocks, and published CMS page bodies no longer revive
  bundled/default content. Missing configuration retains established technical
  fallbacks where applicable.
- Disabled home banner slots suppress automatic placement. An empty homepage does
  not acquire automatically inserted banners.
- Scheduled daily-offer fields distinguish missing from empty; an empty winning
  field clears its base field. Product/pricing engines are unchanged.
- Announcement and enabled banner/hero/daily-offer item boundaries drive the public
  refresh timestamp. Draft item windows do not leak into that aggregate.
- Public cache entries are recomputed after an expired boundary even when the
  cache backend rounds a subsecond TTL. Existing cache-version invalidation remains.
- Content defaults are bootstrap-only once `site-info` exists. Reseeding does not
  recreate deleted pages/media or overwrite explicit empty configuration. A
  partially initialized existing store is deliberately not filled with demo data.
- API routes, record keys, legacy stored fields, optimistic locking, history,
  per-kind capabilities, cache invalidation, and ContentEvent/Reverb dispatch remain.
  No migration or pricing, inventory, finance, or security-engine redesign occurred.

## Verification

- Frontend: full Vitest suite — **432 tests passed in 41 files**.
- Backend: full PHPUnit suite — **330 tests passed / 2,770 assertions**.
- CMS backend contract: **18 tests / 233 assertions passed**, including legacy
  placement compatibility and hidden adopted benefits.
- TypeScript: clean. Guards: **28 rules passed**. Production Vite build: passed.
- PHP formatting: `pint --dirty --test` passed on six touched PHP files.
- `git diff --check`: clean. Build-generated live-catalog sitemap changes were
  excluded from this pass.

Coverage includes source adoption/empty identity, media-picker controls, the five
hub groups, hidden duplicate home editors, enabled/ordered fallback heroes, four
new banner slots and compact checkout, empty home selections, dedicated CTA/
benefits, SEO syntax/metadata, item-cache boundaries, bootstrap reseeding,
authorization, optimistic conflicts, lifecycle, media access, and version history.

## Remaining gaps and acceptance boundaries

- No browser/live acceptance was performed in this implementation pass. Verify
  authenticated save/publish flows, media loading/favicon replacement, Armenian/
  Russian layouts, responsive placement, and two-tab Reverb refresh against the
  running stack before operator acceptance. Automated tests do not prove live
  MySQL concurrency or Reverb connectivity.
- Legacy source conflicts intentionally await operator adoption; there is no
  automatic migration. Preserved compatibility fields are not separate admin
  editors. Existing draft home records are not automatically reconciled.
- SEO validation checks pathname syntax/duplicates, not the existence of every
  arbitrary dynamic record. Product-record suggestions are not populated; valid
  product routes can be entered manually. Preview links help verify destinations.
- The CMS retains its existing administrative preview API. A full-site visual
  draft-preview panel was not added; that is a separate UX enhancement.
- Category-specific banner targeting and separate mobile campaign engines were
  not introduced. Existing placements and responsive storefront presentation are
  preserved.
- Vite still reports a chunk-size warning; unrelated bundle optimization is outside
  this focused CMS pass. No commercial or production-readiness verdict is implied.
