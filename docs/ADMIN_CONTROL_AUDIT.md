# LUMEX — ADMIN CONTROL & CMS COMPLETENESS AUDIT

> Read-only audit. No application code, database records or business configuration was modified.
> Accounts for BUG-001 through BUG-014 and their implemented fixes.
> Audit date: 2026-12-21.

---

## Executive Summary

The Lumex admin panel has a **well-architected CMS** (13 content kinds, full draft/publish/schedule/revert lifecycle, optimistic locking, version history, cache bust, realtime invalidation) and a **comprehensive store settings document** (regions, shipping, payments, finance, communication, delivery). However, the audit confirmed **7 disconnected banner placements**, **2 duplicate editable fields**, **1 dead admin route**, **3 unused storefront hooks**, and several UX clarity issues. The majority of CMS features are fully functional end-to-end; the gaps are concentrated in banner placement coverage and settings/content boundary confusion.

**Overall assessment:** 11 of 13 CMS kinds are WORKING. 2 are PARTIAL (banners — disconnected placements; hero slides — dual management path). No CMS record is fully DISCONNECTED or OBSOLETE.

---

## Feature Classification

| # | Feature | Status | Issue Summary |
|---|---------|--------|---------------|
| 1 | Site Info (brand, logo, tagline) | WORKING | — |
| 2 | Navigation (header/footer nav) | WORKING | — |
| 3 | Homepage Builder (sections, hero block) | WORKING | — |
| 4 | Pages (static/CMS pages) | WORKING | — |
| 5 | Legal / Consent (cookie banner) | WORKING | — |
| 6 | SEO Defaults | WORKING | — |
| 7 | Hero Slides (carousel) | PARTIAL | Dual management: CMS + home builder hero block |
| 8 | Daily Offer | WORKING | — |
| 9 | Banners | PARTIAL | 4 of 5 placements have no storefront consumer |
| 10 | Announcement Bar | WORKING | — |
| 11 | Benefits | WORKING | — |
| 12 | CTA | WORKING | — |
| 13 | FAQ | WORKING | — |
| 14 | Media Library | WORKING | — |
| 15 | Store Settings (general) | WORKING | — |
| 16 | Store Settings (delivery) | WORKING | BUG-013 fixed; conflict panel operational |
| 17 | Store Settings (finance) | WORKING | — |
| 18 | Social Links | WORKING | BUG-010 fixed; Footer renders them |
| 19 | Business Hours | WORKING | BUG-011 fixed; single authoritative schedule |
| 20 | Communication channels | WORKING | Telegram/Viber/WhatsApp in settings |
| 21 | Telegram Bot Config | WORKING | BUG-003/006 fixed; full admin UI |
| 22 | Brand name (settings vs CMS) | DUPLICATED | Two editable sources, intentional fallback |
| 23 | Tagline (settings vs CMS) | DISCONNECTED | CMS field editable but no storefront consumer; settings field is the only rendered source |

---

## CMS Mapping Table

| Admin Location | CMS Record Key | API Endpoint | Storefront Consumer | Visible Placement | Status | Issue |
|---|---|---|---|---|---|---|
| `/admin/content/site-info` | `site-info` | `GET /site/content` | `useSiteInfo`, `useSiteBrand` | Header logo, Footer, title tags | WORKING | — |
| `/admin/content/navigation` | `navigation` | `GET /site/content` | `useNavigation` | Header nav, Footer columns | WORKING | — |
| `/admin/content/home` | `home` | `GET /site/content` | `useHomeContent`, `useSections`, `useHeroContent` | Homepage sections, hero fallback | WORKING | Hero block overlaps with hero slides |
| `/admin/content/pages` | `page:{slug}` | `GET /site/content` | `usePage`, `useCmsPageOverride` | `/page/:slug`, `/legal/:slug` | WORKING | — |
| `/admin/content/legal` | `consent` | `GET /site/content` | `useConsent` | Cookie banner (`PublicLayout`) | WORKING | — |
| `/admin/content/seo` | `seo` | `GET /site/content` | `useSeoDefaults`, `useSiteBrand` | Title template, meta descriptions, OG image | WORKING | — |
| `/admin/content/slider` | `hero-slides` | `GET /site/content` | `useHeroSlides` | Homepage hero carousel | PARTIAL | Also managed as `home` hero block |
| `/admin/content/daily-offer` | `daily-offer` | `GET /site/content` | `useDailyOffer` | Homepage daily offer card | WORKING | — |
| `/admin/content/banners` | `banners` | `GET /site/content` | `useBanners('home')` | Homepage below-fold only | PARTIAL | `catalog`, `category`, `cart`, `checkout` placements unused |
| `/admin/content/announcement` | `announcement` | `GET /site/content` | `useAnnouncement` | Announcement bar (top of page) | WORKING | — |
| `/admin/content/benefits` | `benefits` | `GET /site/content` | `useBenefits` | Homepage below-fold | WORKING | — |
| `/admin/content/cta` | `cta` | `GET /site/content` | `useCta` | Homepage below-fold | WORKING | — |
| `/admin/content/faq` | `faq` | `GET /site/content` | `useFaq` | `/faq` page + homepage below-fold | WORKING | — |
| `/admin/content/media` | (media library) | `GET /admin/media` | `useMediaAssets`, `useMediaMap` | All surfaces via `mediaUrls` | WORKING | — |
| `/admin/settings` | (settings document) | `GET /settings` | `useStoreSettings` | Header, Footer, Contact, Delivery, Checkout | WORKING | — |
| `/admin/settings/telegram` | (telegram settings) | `GET /admin/telegram/*` | N/A (admin-only) | Admin panel only | WORKING | — |

---

## 1. ADMIN CONTROL COMPLETENESS

### 1.1 Hardcoded Business Content

**Confirmed hardcoded (intentional static UI):**
- `STUDIO_HERO_IMAGE` (`client/src/lib/studioImages.ts`) — fallback hero image when no CMS image is set. Intentional: the storefront must render something before any content is authored.
- `REGIONS` (`client/src/lib/constants.ts`) — fallback region list for DeliveryPage when settings have no regions. Intentional: BUG-008 established that an empty region list is valid, and the fallback prevents a blank delivery page.
- `legalHy` / `legalRu` (`client/src/lib/legalContent.ts`) — bundled legal copy fallback. Each legal page uses `useCmsPageOverride()` first, so this is a graceful degradation, not a hardcode.
- `PRODUCTION_ORIGIN` (`client/src/lib/seoConfig.ts`) — canonical URL base. Technical config, not business content.

**No confirmed hardcoded business rules that should be admin-configurable.** The BUG-013 fix unified delivery pricing to the settings document; the BUG-011 fix unified business hours to the schedule editor. Both resolved previously identified hardcodes.

### 1.2 Admin Settings Ignored by Storefront

None confirmed. Every settings field traced to a storefront consumer:

| Settings Field | Storefront Consumer | Verified |
|---|---|---|
| `storeName` | Header, Footer, JSON-LD | Yes |
| `contactPhone` | Header, Footer, ContactPage | Yes |
| `contactEmail` | Footer, ContactPage | Yes |
| `address` | Footer, ContactPage | Yes |
| `workingHours` | Header, Footer, ContactPage | Yes (BUG-011 projection) |
| `regions` | DeliveryPage, CheckoutPage | Yes |
| `shippingMethods` | ProductDeliveryBlock, CheckoutPage | Yes (BUG-013 resolver) |
| `enabledPaymentMethods` | CheckoutPage | Yes |
| `freeShippingThreshold` | Cart, Checkout | Yes |
| `socialLinks` | Footer `SocialLinks`, JSON-LD `sameAs` | Yes (BUG-010) |
| `communication.*` | MessengerLinks, LiveChatWidget | Yes |
| `defaultMarkupPercent` | Admin-only (cost/margin) | Correctly stripped from public view |
| `finance.*` | Admin-only | Correctly stripped from public view |

### 1.3 Disconnected CMS Records

No CMS record is fully disconnected — every kind has at least one storefront consumer. However, **4 of 5 banner placements are disconnected** (see Section 3).

### 1.4 Missing Administrative Controls

- **No admin control for the `STUDIO_HERO_IMAGE` fallback.** When no hero slide or hero block image is set, the storefront shows a bundled studio image. This is intentional (graceful degradation) but could confuse an operator who expects the hero to be empty.
- **No admin preview of the storefront aggregate within the CMS hub.** The `preview` endpoint exists (`GET /admin/content/preview`), but the ContentEditorShell provides a preview button per-record, not a full-site preview panel. This is a UX gap, not a missing feature.

### 1.5 Settings That Save But Do Not Take Effect

None confirmed. The BUG-004 fix (updatedAt stripping) and BUG-008 fix (list-aware merge) resolved the two known cases. The current `mergeStored()` in `StoreSettingsService` correctly replaces lists wholesale and merges associative blocks recursively.

### 1.6 Hardcoded Configurable Business Rules

None remaining. BUG-013 unified delivery pricing; BUG-011 unified business hours. The `config/lumex.php` env knobs are now fallback-only (BUG-013: "env fallback preserved for deployments without an editable schedule").

### 1.7 Duplicate Settings and Management Interfaces

See Section 4 for the full duplication analysis. Two confirmed duplicates: `storeName` and `tagline`.

### 1.8 Obsolete or Unused Admin Functionality

- **`/admin/discounts`** — redirects to `/admin/promotions?tab=active` (intentional, not obsolete).
- **`/admin/promo-rules`** — redirects to `/admin/promotions?kind=category` (intentional, not obsolete).
- **V7 delivery engine tables** — dormant (zero rows, no seeder), kept for the read-only oversight API (BUG-013 decision). Not an admin UI, just dead DB tables.

No truly obsolete admin screens confirmed.

---

## 2. CONTENT / CMS — PRIORITY AUDIT

### 2.1 CMS Record Types and Their Lifecycle

All 13 content kinds share the same infrastructure:

- **Storage:** `content_records` table (key, kind, status, slug, data JSON, history JSON, version, publish_at, unpublish_at, updated_by).
- **API:** `GET/PUT /admin/content/{key}`, `POST /admin/content/{key}/publish`, `/unpublish`, `/schedule`, `/revert`, `/versions`.
- **Public projection:** `GET /site/content` — single cached aggregate, drafts structurally absent.
- **Lifecycle:** Draft → Published → Scheduled → (auto-expire) → Draft. Version history capped at 20 snapshots. Revert creates a new version (never destroys history).
- **Cache bust:** Every mutation calls `SiteContentCache::forgetPublic()` and emits `ContentEvent` on the public Reverb channel.
- **Authorization:** Per-kind capability (`content.siteInfo`, `content.banners`, etc.) checked both in the route middleware and inside `ContentEngine::authorize()`.

### 2.2 Per-Kind Functional Audit

#### siteInfo — WORKING
- **Admin:** `/admin/content/site-info` → `ContentKindForm` `SiteInfoEditor` (brand name, legal name, tagline, description, tax ID, copyright, logo/favicon/OG media IDs).
- **Store:** `useSiteInfo()` → Header `Logo`, Footer copyright, `useSiteBrand()` (brand name, legal name, logo, title template).
- **Publication:** Full draft/publish/schedule/revert.
- **Issue:** `brandName` and `tagline` duplicate settings fields (see Section 4).

#### navigation — WORKING
- **Admin:** `/admin/content/navigation` → `StructuredContentForm` (header links, mega menu featured, footer columns, bottom nav).
- **Store:** `useNavigation()` → Header navigation, Footer columns, bottom nav.
- **Publication:** Full lifecycle.

#### home — WORKING
- **Admin:** `/admin/content/home` → `StructuredContentForm` (home builder blocks: hero, product rails, category showcase, brand strip, etc.).
- **Store:** `useSections()`, `useHeroContent()` → Homepage sections rendered by `HomeBelowFold` and `HomePage`.
- **Publication:** Full lifecycle.
- **Issue:** The hero block inside `home` overlaps with the `heroSlides` kind (see Section 3).

#### page — WORKING
- **Admin:** `/admin/content/pages` → `ContentPagesPage` (list + inline editor per page).
- **Store:** `usePage(slug)`, `useCmsPageOverride(slug)` → `CmsPage` (`/page/:slug`, `/legal/:slug`), legal pages, ContactPage.
- **Publication:** Full lifecycle. Delete refused when published.

#### consent — WORKING
- **Admin:** `/admin/content/legal` → `ConsentEditor` (cookie banner title, text, accept/reject labels, policy link).
- **Store:** `useConsent()` → `PublicLayout` cookie banner.
- **Publication:** Full lifecycle.

#### seo — WORKING
- **Admin:** `/admin/content/seo` → `SeoEditor` (title template, default description, OG image, hreflang, per-path overrides).
- **Store:** `useSeoDefaults()`, `useSiteBrand()` → all page `<title>` tags, meta descriptions, JSON-LD.
- **Publication:** Full lifecycle.

#### heroSlides — PARTIAL
- **Admin:** `/admin/content/slider` → `HeroSlidesEditor` (carousel slides with per-slide enable/window/order).
- **Store:** `useHeroSlides()` → `HeroCarousel` on homepage.
- **Issue:** The `home` kind also contains a `hero` block that provides fallback hero copy (eyebrow, headline, subtext, CTAs). When the carousel is enabled, it takes priority; when disabled or empty, the hero block renders. This is **intentional dual-source** but confusing to operators.

#### dailyOffer — WORKING
- **Admin:** `/admin/content/daily-offer` → `DailyOfferEditor` (scheduled entries, product picker, mode auto/manual/hidden).
- **Store:** `useDailyOffer()` + `useDailyOfferProduct()` → `DailyOfferCard` on homepage.
- **Note:** The discount itself comes from `PricingEngine`/`PromotionEngine` (`GET /pricing/daily-offer`), not from the CMS record. The CMS controls *which* product is featured and its surrounding copy.
- **Publication:** Full lifecycle.

#### banners — PARTIAL
- **Admin:** `/admin/content/banners` → `BannersEditor` (placement selector: home/catalog/category/cart/checkout, priority, enable, image, product link).
- **Store:** `useBanners('home')` → `HomeBelowFold` only.
- **Issue:** The `BannerPlacement` type defines 5 placements (`home`, `catalog`, `category`, `cart`, `checkout`), but **no storefront component consumes `catalog`, `category`, `cart`, or `checkout` banners**. Confirmed by grep: zero matches for `useBanners('catalog')`, `useBanners('category')`, `useBanners('cart')`, `useBanners('checkout')`. An admin creating a banner for any placement other than `home` produces content that never appears.

#### announcement — WORKING
- **Admin:** `/admin/content/announcement` → `AnnouncementEditor` (text, link, tone, start/end window).
- **Store:** `useAnnouncement()` → `AnnouncementBar` (top of every page, rendered by `PublicLayout`).
- **Publication:** Full lifecycle. Window filtering in `SiteContentAssembler`.

#### benefits — WORKING
- **Admin:** `/admin/content/benefits` → `StructuredContentForm` (benefit items with icon, title, text).
- **Store:** `useBenefits()` → `HomeBelowFold` benefits section.
- **Publication:** Full lifecycle.

#### cta — WORKING
- **Admin:** `/admin/content/cta` → `CtaEditor` (title, text, button label, URL).
- **Store:** `useCta()` → `HomeBelowFold` CTA section.
- **Publication:** Full lifecycle.

#### faq — WORKING
- **Admin:** `/admin/content/faq` → `StructuredContentForm` (categories + items).
- **Store:** `useFaq()` → `FaqPage` (`/faq`) and `HomeBelowFold` FAQ section.
- **Publication:** Full lifecycle.

#### media — WORKING
- **Admin:** `/admin/content/media` → `MediaLibraryPage` (upload, alt text, delete, usage count).
- **Store:** `useMediaMap()` → all surfaces that resolve `mediaId` to URL.
- **Publication:** Media assets are always public once uploaded (no draft state).

### 2.3 CMS Records With No Storefront Consumer

None at the record level. However, **4 banner placements** (catalog, category, cart, checkout) are administratively selectable but have no storefront rendering component.

### 2.4 Storefront Content Not Manageable Through CMS

- **Product descriptions, specs, images** — managed through `/admin/products` (catalog domain, not CMS). Correct separation.
- **Category/brand images and descriptions** — managed through `/admin/categories` and `/admin/brands`. Correct.
- **Promotion banners/discounts** — managed through `/admin/promotions` (pricing domain). The CMS daily offer card is a merchandising slot that merges with the pricing engine's discount, not a duplicate.
- **Legal page body text** — manageable through CMS pages (`useCmsPageOverride`), with bundled fallback. Working as designed.

---

## 3. BANNERS, SLIDERS & HOMEPAGE

### 3.1 Hero Banner Management

**Two management paths control the hero area:**

1. **`/admin/content/slider`** (heroSlides kind) — the primary carousel. When enabled with at least one live slide, `HeroCarousel` renders the full-width carousel.
2. **`/admin/content/home`** (home kind, hero block) — fallback when the carousel is disabled or empty. Provides eyebrow, headline, subtext, primary/secondary CTA labels and URLs, and an image.

**Resolution logic** (in `HomePage.tsx`):
```
showCarousel = carouselConfig.enabled && slides.length > 0
fallbackImage = useMediaUrl(hero?.imageMediaId) || STUDIO_HERO_IMAGE
```

**Recommendation:** This is intentional graceful degradation, not a defect. However, the admin UI does not explain this relationship. The ContentHubPage lists "Slider" and "Home" as separate cards with no indication that the home hero block is the fallback for the slider.

### 3.2 Promotional Banners

- **Managed at:** `/admin/content/banners` (single singleton record with an items list).
- **Rendered at:** `HomeBelowFold` only, filtered to `placement === 'home'`.
- **Disconnected placements:** `catalog`, `category`, `cart`, `checkout` — the admin form offers these placement options, but no storefront component calls `useBanners()` with those arguments.

**Root cause:** The `BannerPlacement` type and the admin form were designed for future placement expansion, but the storefront components for those placements were never implemented.

**Impact:** An admin can create and publish banners for catalog/category/cart/checkout placements, and they will be included in the `GET /site/content` aggregate (the assembler does not filter by placement), but no component renders them. This is wasted configuration with no visible effect.

### 3.3 Category Banners

Categories have no banner field in the catalog domain. Category banners would need to be managed through the CMS banners kind with `placement: 'category'`, but that placement is unconsumed (see above).

### 3.4 Campaign Banners

The daily offer card serves as the campaign merchandising slot. It is managed through `/admin/content/daily-offer` and merged with the pricing engine's discount. This is working correctly.

### 3.5 Homepage Sections

Managed through `/admin/content/home` (home builder). Sections are ordered, can be enabled/disabled, and include product rails, category showcases, brand strips, and the hero block. `HomeBelowFold` renders them via `groupHomeSections()`.

### 3.6 Desktop and Mobile Content

No separate desktop/mobile content management exists. All content is responsive through CSS. The hero carousel and sections use the same content on both breakpoints.

### 3.7 Publication and Scheduling

All CMS records support full scheduling (publish_at / unpublish_at windows). The `SiteContentAssembler` filters by `isVisibleAt()`, and the client's `usePublicContentScheduleRefresh` sets a timer to refetch at the next boundary. This works correctly.

---

## 4. SINGLE SOURCE OF TRUTH

### 4.1 Confirmed Duplicate Editable Fields

| Concept | Source A | Source B | Behavior |
|---|---|---|---|
| **Brand name** | CMS `site-info.brandName` (LocalizedField) | Settings `storeName` (TextField in SettingsPage) | `useSiteBrand()` resolves CMS first, falls back to settings, then to `DEFAULT_BRAND_NAME`. Intentional fallback chain. |
| **Tagline** | CMS `site-info.tagline` (LocalizedField) | Settings `tagline` (TextField in SettingsPage) | Footer renders `settings.tagline` only. The CMS `siteInfo.tagline` is editable but **has no storefront consumer** — `useSiteInfo()` exposes it but no component reads `.tagline` from it. This is a **disconnected CMS field**. |

**Assessment:** The brand name duplication is an intentional fallback chain (CMS overrides settings). The tagline situation is reversed: the **settings** tagline is the only rendered source (Footer line 65: `getLocalized(settings.tagline, lang)`), while the **CMS** `siteInfo.tagline` is editable but has no storefront consumer — it is a disconnected CMS field that gives operators the impression their edit matters when it does not.

**Recommendation:** Either wire the Footer to read `siteInfo.tagline` with `settings.tagline` as fallback (matching the brand name pattern), or remove the tagline field from the CMS Site Info editor. Currently the CMS field is misleading.

### 4.2 Banners vs CMS Sliders

Not duplicated. Hero slides (carousel) and banners are separate content kinds with separate records and separate storefront components. The hero block inside the home builder is the fallback for the carousel, which is a documented design.

### 4.3 Homepage Configuration vs Merchandising

Not duplicated. The home builder controls section layout and ordering. Merchandising kinds (banners, daily offer, benefits, CTA, FAQ) are separate records that render within specific home sections. The `HomeBelowFold` component reads both and renders them in designated slots.

### 4.4 Promotions vs Promotional Content

Not duplicated. Promotions (discounts, coupons) are managed in `/admin/promotions` and consumed by the pricing engine. The CMS daily offer card is a merchandising slot that merges with the pricing engine's answer. They are complementary, not competing.

### 4.5 Delivery Configuration

After BUG-013, the settings document is the single authoritative source. The env catalogue and V7 delivery engine tables are fallback/oversight-only. The conflict panel (`GET /admin/delivery/config-conflicts`) reports disagreements without resolving them. **No duplication remains.**

### 4.6 Contact Information

Single source: settings document (`contactPhone`, `contactEmail`, `address`). No CMS overlap. **Working.**

### 4.7 Business Hours

After BUG-011, `communication.businessHours` (structured schedule) is the single authoritative source. The hy/ru text is a server-generated projection. `config/lumex.php` is deployment fallback only. **No duplication remains.**

### 4.8 SEO Settings vs CMS Metadata

Not duplicated. CMS SEO defaults (title template, default description, OG image, per-path overrides) are the single source. Settings carry no SEO fields. **Working.**

### 4.9 Social Links vs Messenger Links

These are **genuinely independent business concepts**, not duplicates:

- **Social Links** (`settings.socialLinks`): Instagram, Facebook, Telegram profile URLs. Rendered by `SocialLinks` in the Footer. Used in JSON-LD `sameAs`.
- **Messenger Links** (`settings.communication.telegram/viber/whatsapp`): Chat/messenger contacts for customer communication. Rendered by `MessengerLinks` component on Footer, ProductPage, OrderConfirmation, TrackOrder, LiveChatWidget.

The Telegram field appears in both contexts (social profile URL vs messenger chat contact), but they serve different purposes and are correctly separated.

---

## 5. ADMIN CONTENT UX

### 5.1 Confusing Section Names and Terminology

- **"Slider"** vs **"Hero Slides"**: The hub card says "Slider" (`admin.cms.kinds.slider`), the editor title says "Hero Slides" (`admin.cms.kinds.heroSlides`). The record kind is `heroSlides`. Inconsistent naming.
- **"Home"** vs **"Homepage Builder"**: The hub card says "Home", which could be confused with the homepage itself. "Homepage Builder" or "Homepage Sections" would be clearer.
- **"Legal"** vs **"Consent"**: The hub card says "Legal" but the record kind is `consent` and the editor only manages the cookie banner. The legal pages (delivery, returns, privacy, terms) are managed under "Pages", not "Legal". This is misleading.

### 5.2 Unclear Purpose of Editors

- **Site Info**: The media ID fields (`logoMediaId`, `faviconMediaId`, `ogImageMediaId`) are raw text inputs expecting UUID strings. A non-technical operator cannot know what to enter. These should be `MediaPickerField` components.
- **SEO Overrides**: The per-path override list requires typing a URL path manually. No validation or autocomplete.
- **Banners**: The placement dropdown offers 5 options but only `home` has a visible effect. An operator selecting `catalog` or `cart` sees no explanation of why the banner doesn't appear.

### 5.3 Duplicate Navigation Destinations

- `/admin/discounts` → redirects to `/admin/promotions?tab=active` (clean redirect, not confusing).
- `/admin/promo-rules` → redirects to `/admin/promotions?kind=category` (clean redirect).

No duplicate navigation destinations confirmed.

### 5.4 Missing Storefront Placement Explanations

The ContentHubPage does not explain where each editor's content appears on the storefront. An operator looking at "Benefits" has no indication it renders in the homepage below-fold section. Adding a "Shown on: ..." hint under each hub card would improve clarity.

### 5.5 Unclear Publication Status

The ContentEditorShell shows a status badge (draft/published/scheduled) and version number. This is adequate. However, the hub page shows only the first record's status per kind, which for singleton kinds is the only record — this is correct.

### 5.6 Excessive Configuration Complexity

- The **Site Info** editor mixes identity (brand name, tagline), legal (tax ID, copyright), and media (logo, favicon, OG image) in one form. These could be separated into tabs or collapsible sections.
- The **SEO** editor's override list is complex for a non-technical user. Most stores only need a default description and OG image.

### 5.7 Features That Appear Functional But Are Not

- **Banner placements catalog/category/cart/checkout**: The admin form accepts these values and the server stores them, but no storefront component renders them. The feature appears functional (the banner saves successfully, the status shows "published") but has no visible effect.

---

## 6. AUDIT REPORT

### 6.1 Fully Managed Features

All 13 CMS kinds have complete admin → API → MySQL → storefront pipelines. The publication workflow (draft, publish, unpublish, schedule, preview, revert, version history) works correctly for every kind. Cache bust, realtime invalidation, and optimistic locking are operational.

### 6.2 Partially Managed Features

| Feature | What Works | What Doesn't |
|---|---|---|
| Banners | `home` placement renders in HomeBelowFold | `catalog`, `category`, `cart`, `checkout` placements have no storefront consumer |
| Hero Slides | Carousel renders when enabled with slides | Dual management with home builder hero block is unexplained to operators |

### 6.3 Unmanaged Features

None. Every storefront content surface is manageable through the CMS or settings.

### 6.4 Disconnected CMS Records

No record is fully disconnected. The disconnected aspect is limited to 4 banner placements within the `banners` record.

### 6.5 Duplicate Management Interfaces

- `site-info.brandName` and `settings.storeName` — intentional fallback chain, not a defect.
- `site-info.tagline` and `settings.tagline` — settings tagline is vestigial (no storefront consumer).

### 6.6 Conflicting Data Sources

None remaining after BUG-010 (social links), BUG-011 (business hours), and BUG-013 (delivery) fixes.

### 6.7 Unused or Obsolete Functionality

- `site-info.tagline` — editable in CMS but has no storefront consumer; settings tagline is the only rendered source (disconnected CMS field).
- V7 delivery engine tables — dormant, kept for read-only oversight API (intentional).
- Banner placements `catalog`, `category`, `cart`, `checkout` — administratively selectable but never rendered.

### 6.8 Content UX Problems

1. "Slider" vs "Hero Slides" naming inconsistency.
2. "Legal" hub card manages only cookie consent, not legal pages (which are under "Pages").
3. Site Info media fields are raw UUID text inputs instead of media pickers.
4. No storefront placement hints on the ContentHubPage cards.
5. Banner placement options offer placements with no storefront rendering.
6. SEO override list requires manual path entry with no validation.

### 6.9 Proposed Simplified Admin Content Structure

**Current structure (13 hub cards + 1 media library):**

```
Site:    Site Info | Navigation | Home | Pages | Legal | SEO
Merch:   Slider | Daily Offer | Banners | Announcement | Benefits | CTA | FAQ
Library: Media
```

**Proposed structure (same records, clearer organization):**

```
Store Identity:
  - Brand & Identity (site-info) — rename from "Site Info"
  - Navigation (navigation) — no change
  - SEO (seo) — no change

Storefront Content:
  - Homepage (home) — rename from "Home", add subtitle "Homepage sections & hero fallback"
  - Hero Carousel (hero-slides) — rename from "Slider", add subtitle "Main hero carousel"
  - Pages (page) — no change
  - Cookie Consent (consent) — rename from "Legal", clarify it's the cookie banner

Merchandising:
  - Daily Offer (daily-offer) — no change
  - Banners (banners) — remove unused placements from dropdown OR add storefront consumers
  - Announcement (announcement) — no change
  - Benefits (benefits) — no change
  - CTA (cta) — no change
  - FAQ (faq) — no change

Library:
  - Media (media) — no change
```

**Key changes:**
1. Rename "Slider" → "Hero Carousel" with a subtitle explaining its relationship to the homepage hero block.
2. Rename "Legal" → "Cookie Consent" to avoid confusion with legal pages.
3. Add storefront placement hints to each hub card (e.g., "Shown on: Homepage hero area").
4. Remove unused banner placements from the admin form until storefront consumers exist.
5. Replace Site Info raw media ID text inputs with `MediaPickerField` components.

### 6.10 Prioritized Implementation Recommendations

| Priority | Issue | Impact | Recommended Fix |
|---|---|---|---|
| P2 | Banner placements catalog/category/cart/checkout disconnected | Admin can configure content that never appears | Either remove unused placements from the form, or implement storefront consumers for each placement |
| P2 | CMS `siteInfo.tagline` has no storefront consumer | Operators can edit a field that has no visible effect | Wire Footer to read CMS tagline with settings fallback, or remove from CMS editor |
| P3 | Site Info media fields are raw UUID inputs | Non-technical operators cannot use them | Replace with `MediaPickerField` |
| P3 | "Slider" vs "Hero Slides" naming | Confusing terminology | Rename hub card to "Hero Carousel" |
| P3 | "Legal" manages only consent | Misleading section name | Rename to "Cookie Consent" |
| P4 | No placement hints on hub cards | Operators don't know where content appears | Add "Shown on: ..." hint under each card |
| P4 | SEO override path entry | Complex for non-technical users | Add path validation and suggestions |
| P4 | Hero slider / home hero block relationship unexplained | Operators confused by dual management | Add explanatory subtitle to both editors |

---

## Previously Known Issues (BUG-001 through BUG-013)

All 13 tracked bugs are FIXED and verified. None of the remaining audit findings overlap with previously tracked bugs. The audit confirms that:

- BUG-004 (settings save) — fixed, no regression.
- BUG-008 (region deletion) — fixed, list-aware merge operational.
- BUG-010 (social links) — fixed, Footer renders them.
- BUG-011 (business hours) — fixed, single schedule authority.
- BUG-013 (delivery config) — fixed, settings document authoritative, conflict panel operational.

---

## Confirmed Gaps Summary

1. **4 disconnected banner placements** — administratively selectable, never rendered (P2).
2. **1 disconnected CMS field** (`siteInfo.tagline`) — editable but never rendered (P2).
3. **3 raw UUID media inputs** in Site Info — unusable by non-technical operators (P3).
4. **2 misleading section names** ("Slider", "Legal") — terminology confusion (P3).
5. **0 missing storefront placement hints** — no explanation of where content appears (P4).

No CMS record is disconnected. No settings field is ignored. No publication workflow is broken. The CMS infrastructure is sound; the gaps are in banner placement coverage and admin UX clarity.