# LUMEX CMS — Content Model & Authoring Guide

> Living spec for the Workstream-2 content layer. Mirrors the code in
> `src/services/types.ts` (content model), `src/services/mockApiContent.ts`
> (engine), `src/services/contentSeed.ts` (defaults), `src/lib/contentRules.ts`
> (pure rules), `src/lib/richText.ts` (sanitizer) and `src/hooks/useContent.ts`
> (read/write hooks). In authoritative mode the same contract is owned by
> `server/app/Services/Content/` and `server/app/Models/ContentRecord.php` (§12).
> Keep this file and those modules in sync.

## 1. Demo limitation (read first)

With `VITE_API_TRANSPORT=mock` (the default) LUMEX is **browser-only**: all content
lives in IndexedDB (`lumex_db`) and there is no backend. Consequences that are true
and must never be hidden:

- Content authored in Admin is visible **in that browser only**. Another device
  or a cleared browser profile starts from the seed defaults again.
- Cross-tab sync is real (BroadcastChannel + the `contentChanged` invalidation
  domain). Cross-**device** sync would require a real server; the WebSocket
  transport (`client/devtools/dev-relay.mjs`, enabled by `VITE_WS_URL`) only relays
  events between tabs of the same relay, it does not persist content.
- Backups/exports (`BackupPage`) are the durable artifact: they serialize the
  content + media stores so a shop can move data between browsers.

With `VITE_API_TRANSPORT=http` the server is the authority and every limitation above
disappears — see **§12**. The two modes are never mixed silently: a backend-only
primitive (media folders, private documents, byte replacement, the chat order link)
rejects with `501 NOT_IMPLEMENTED` offline rather than pretending to work.

## 2. Two content layers (what lives where)

| Layer | Holds | Source of truth | Editable in Admin |
|-------|-------|-----------------|-------------------|
| **System UI strings** | buttons, labels, form hints, nav chrome, empty states, error copy | `src/lib/i18n.ts` (flat hy/ru dictionary, key-parity enforced) | No — code change |
| **Marketing / informational content** | hero, benefits, CTA, FAQ, banners, announcement, pages, legal/consent, site identity, SEO defaults, navigation links | IndexedDB `content` store, seeded from `contentSeed.ts` | Yes — CMS |

Rule of thumb: if a visitor-facing string is *merchandising* (it sells or
informs) it belongs in the content store; if it is *chrome* (it operates the
UI) it stays in `i18n.ts`. The seed copies the current marketing strings out of
`i18n.ts` verbatim so the storefront is **visually identical** right after
migration.

## 3. Fallback chain (never a raw key, "undefined" or empty block)

For every localized value the resolver is:

```
requested locale (hy|ru)  →  the other locale  →  seed default  →  ''
```

Implemented by `resolveLocalized(value, lang, seedDefault)` and
`resolveLocalizedRichText(value, lang)` in `src/lib/richText.ts`. Storefront
components never read `.hy` / `.ru` directly — they go through
`useContentTranslator()` (see §7) so a missing `ru` translation silently falls
back to `hy` instead of rendering blank.

## 4. Content kinds, keys and lifecycle

A record is `ContentRecord<K>`:

```
id, kind, key, status, publishAt?, unpublishAt?, data, version,
updatedAt, updatedBy, updatedById, history[<=20]
```

- `key` is stable. Singletons use a fixed key (`SINGLETON_CONTENT_KEYS`);
  pages use `page:${slug}` (`pageKey(slug)`).
- `status` is `draft | published | scheduled`.
- Visibility at time `now` is decided by `isPubliclyEffective` /
  `isRecordEffective`:
  - `draft` → never visible.
  - `published` → visible unless `unpublishAt` has passed.
  - `scheduled` → visible only within `[publishAt, unpublishAt)`.

| kind | key | data type | gated by capability |
|------|-----|-----------|---------------------|
| `siteInfo` | `site-info` | `SiteInfoContent` | `content.siteInfo` (admin) |
| `navigation` | `navigation` | `NavigationContent` | `content.navigation` (admin) |
| `home` | `home` | `HomeContent` (blocks) | `content.homeBuilder` (admin) |
| `banners` | `banners` | `BannersContent` | `content.banners` (manager) |
| `heroSlides` | `hero-slides` | `HeroSlidesContent` | `content.merchandising` (manager) |
| `dailyOffer` | `daily-offer` | `DailyOfferContent` | `content.merchandising` (manager) |
| `announcement` | `announcement` | `AnnouncementContent` | `content.announcement` (manager) |
| `benefits` | `benefits` | `BenefitsContent` | `content.benefits` (manager) |
| `cta` | `cta` | `CtaContent` | `content.cta` (manager) |
| `faq` | `faq` | `FaqContent` | `content.faq` (manager) |
| `page` | `page:${slug}` | `PageContent` | `content.pages` (admin) |
| `consent` | `consent` | `ConsentContent` | `content.legal` (admin) |
| `seo` | `seo` | `SeoDefaultsContent` | `content.seo` (admin) |

Seed page slugs: `about, contact, delivery, returns, warranty, payment-info,
privacy, terms, cookies`.

### Home builder blocks

`HomeContent.blocks` is an ordered list of typed blocks, each with
`id / kind / enabled / order`. Kinds: `hero, categoryTiles, productRail,
brandsRow, benefits, bannerStrip, darkCta, newsletter, callback, testimonials,
richText, faqTeaser`. The storefront renders `blocks.filter(enabled).sort(order)`
via `useSections()`.

`benefits` and `darkCta` home blocks are **placement markers**: their item/title
fields are optional, and when omitted the block renders the standalone
`benefits` / `cta` content record (single source of truth shared with the
Benefits and CTA admin pages). This avoids duplicating the same marketing copy
in two places.

## 5. Rich text = structured AST, never HTML

Content bodies are stored as `RichText` (an array of typed blocks:
`paragraph | heading(1-3) | list | image | break`, with inline `text | link`).
There is **no `dangerouslySetInnerHTML` anywhere**. Rendering
(`src/components/common/RichText.tsx`) walks the AST and produces React
elements; images resolve a `mediaId` to a URL through the media registry and
render via `<LumexImage />`.

`sanitizeRichText(nodes)` (`src/lib/richText.ts`) is applied before render and
is idempotent. It:

- drops unknown / malformed node types,
- clamps heading levels to `1|2|3`,
- strips control characters from text,
- rewrites every link `href` through `safeUrl`.

### URL allowlist

`isAllowedUrl` permits only:

- internal `#fragment`, `?query`, and `/path` (but **not** protocol-relative
  `//host`),
- absolute URLs whose scheme is `http:`, `https:`, `tel:` or `mailto:`.

Everything else (`javascript:`, `data:`, `vbscript:`, scheme-less
`example.com`, control-char smuggled `java\nscript:`) resolves to `#`. External
`http(s)` links are rendered with `rel="noopener noreferrer" target="_blank"`.

## 6. Versioning, revert and audit

Every mutation goes through the engine and:

1. checks the role capability **inside the api** (`assertCanManageContent`),
   not only in the UI;
2. runs an optimistic-concurrency check (`assertExpectedVersion` → HTTP 409
   `VERSION_CONFLICT` on a stale `expectedVersion`);
3. pushes the *previous* data into `history` as a `ContentVersionSnapshot`
   (`version, data, diffSummary, updatedAt, updatedBy, updatedById`), capped at
   the last **20** (`MAX_CONTENT_VERSIONS`), newest first;
4. bumps `version` and stamps the actor;
5. writes an audit-log entry (`recordAuditLog`) with a deterministic
   `summarizeContentDiff` summary.

`commitContentVersion(record, nextData, actor, opts)` is the pure core of this
and is unit-tested directly. **Revert** (`revertContentToVersion(key, version)`)
re-commits a historical snapshot's data as a *new* version — history is never
destroyed, so a revert is itself revertable.

## 7. Hooks API (the only sanctioned read/write path)

Storefront and Admin must not call `api.*Content*` directly — they use
`src/hooks/useContent.ts`.

**Language / resolver**
- `useContentLang(): Locale`
- `useContentTranslator(): (value, seedDefault?) => string` — applies §3.

**Storefront reads** (all cheap `useMemo` selectors over ONE aggregate query,
`useSiteContent()` → `api.getPublicSiteContent()`, `staleTime` 120s):
- `useSiteContent()`, `useSiteInfo()`, `useNavigation()`, `useHomeContent()`,
  `useSections()`, `useHeroContent()`, `useBenefits()`, `useFaq()`, `useCta()`,
  `useAnnouncement()`, `useConsent()`, `useSeoDefaults()`,
  `useBanners(placement?)`, `usePage(slug)`.

**Admin reads**: `useContentList(kind?)`, `useContentRecord(key)`,
`useContentVersions(key)`, `useContentCompleteness()`,
`usePreviewSiteContent(enabled)` (staff-only aggregate that includes drafts).

**Admin mutations** (each invalidates the central `contentChanged` domain on
success): `useSaveContentDraft()`, `usePublishContent()`,
`useUnpublishContent()`, `useScheduleContent()`, `useRevertContent()`.

**Media**: `useMediaAssets()`, `useMediaUsage(id)`, `useCreateMediaAsset()`,
`useUpdateMediaAlt()`, `useDeleteMediaAsset()`.

## 8. Media registry

Images are `MediaAsset` records in the `media` store
(`id, url, filename, alt{hy,ru}, width?, height?, createdAt, uploadedBy?`).
Content references an asset by `mediaId` (never a raw URL in rich text). Before
rendering, a `MediaResolver` maps `mediaId → {url, alt}`.

`deleteMediaAsset(id)` scans all content records for the id
(`getMediaAssetUsage`) and refuses with HTTP 409 `MEDIA_IN_USE` when the asset is
still referenced — no orphaned image can silently break the storefront.

## 9. Realtime & cache invalidation

A committed mutation makes `apiClient` publish ONE `content.changed` event on the
`public` topic. `RealtimeClient` maps it to the `contentChanged` domain, and
`DOMAIN_INVALIDATION_MAP.contentChanged` (`src/lib/queryKeys.ts`) invalidates:
the public aggregate, every content list/record/versions/completeness query, the
media registry, the sitemap, and the admin audit log. `subscribeCrossTabDomainSync`
replays the same invalidation in every other open tab. Net effect: edit in Admin,
watch the storefront update live — no reload, in any tab of the same browser.

## 10. Seeding & migration safety

`ensureContentSeeded(db)` is idempotent and independent of the product/order
seed. It writes a `meta.contentSeeded` marker and only inserts records whose
`key` does not already exist, so re-running it (or upgrading `DB_VERSION` 7 → 8)
never overwrites authored content and never touches orders/carts/users/sessions.
Seed text is copied verbatim from the current `i18n.ts` hy/ru marketing strings,
so the migrated storefront is pixel-identical to the pre-CMS one until an editor
changes something.

## 11. Completeness dashboard

`checkPublicContentCompleteness(content)` (pure) and `checkContentCompleteness()`
(staff, DB-backed) return `CompletenessIssue[]`
(`severity: error|warning`, `code: empty_field | missing_translation |
expired_banner | missing_alt | broken_link`, `where`, `detail`). A required field
empty in both locales is an **error**; a present `hy` with empty `ru` is a
**warning**; a banner whose `endsAt` has passed is a **warning**. The Admin
content dashboard surfaces these so missing translations are visible before
publish, not after.

## 12. V9 — the server-backed CMS (authoritative mode)

With `VITE_API_TRANSPORT=http` the same model, the same keys, the same lifecycle and
the same fallback chain are owned by the backend. The client types in §4 are the
contract; the server stores them verbatim (kind values are camelCase precisely so the
API does not need a translation layer to read its own records back).

### Server modules

| Module | Responsibility |
| --- | --- |
| `App\Services\Content\ContentEngine` | the single write path: capability per kind, `expectedVersion` concurrency, `history` snapshots, audit, cache invalidation |
| `App\Services\Content\SiteContentAssembler` | builds the public aggregate — the server-side twin of `assembleSiteContent` |
| `App\Services\Content\ContentDocumentValidator` | server-side gate for authored payloads (the sanitizer's authority, not just the renderer's) |
| `App\Services\Content\MediaReferences` | extracts the `mediaId`s an authored document points at (usage + safe delete) |
| `App\Services\Content\ContentCompletenessChecker` | the §11 dashboard, plus `missing_alt` and `broken_link` |
| `App\Services\Content\MediaLibrary` | uploads, optimization, replacement, folders, privacy, safe delete |
| `App\Support\SiteContentCache` | one versioned cache key for the aggregate, bumped after commit |

### What changes in practice

- **Visibility is decided server-side.** `ContentStatus::isEffective` mirrors
  `isPubliclyEffective` exactly: `draft` never, `published` unless `unpublishAt`
  passed, `scheduled` only inside the half-open `[publishAt, unpublishAt)`. A
  campaign that ends at 00:00 is gone at 00:00.
- **One read per page view.** `GET /api/v1/site/content` returns the whole
  storefront's content, and drafts / unpublished pages / private media are
  structurally absent from it. The staff `preview` aggregate includes drafts and is
  never cached.
- **Ordering and scheduling are data.** `home.blocks` keeps `order`; pages keep their
  order; `dailyOffer.scheduled[]` holds future offers that merge over the base fields
  while their window is open; `nextScheduleChangeAt` tells the storefront when to
  revalidate.
- **Media is a library, not a data URL.** Assets are rows on a Laravel disk keyed by
  uuid; content references a `mediaId`, never a URL. The aggregate's `mediaUrls`
  maps uuid → public storage URL. Upload keeps the master and writes a downscaled WebP
  derivative; `replace` swaps the bytes behind the same uuid so every reference keeps
  rendering; delete is refused with `409 MEDIA_IN_USE` while anything points at the
  asset. A `private` document has no public URL anywhere in the JSON and is readable
  only through the authorized download route.
- **Daily offers stay inside the promotion engine.** `dailyOffer` stores the mode
  (`manual` | `auto` | `hidden`), the product, the fallback product, dedicated
  artwork, copy and the window — **no price and no discount**. `DailyOfferCard`
  resolves money through `useAuthoritativePriceCard('product', id)` (V5
  `PricingEngine` / `PromotionEngine`) and only shows a badge when the campaign is
  genuinely active, re-rendering when the window closes. A banner linked to a
  promotion renders the live percentage instead of hand-written copy.
- **Invalidation is server-driven.** A committed write publishes `content.changed`;
  `DOMAIN_INVALIDATION_MAP.contentChanged` drops the aggregate, the content
  lists/records/versions/completeness, the media registry, the sitemap and the audit
  log. In backend mode the facade does **not** echo a local event, so one mutation
  produces exactly one invalidation.
- **Bilingual content is enforced, not hoped for.** A present `hy` with an empty `ru`
  is a warning on the completeness dashboard; the resolver (§3) is unchanged, so a
  missing Russian string falls back to Armenian instead of rendering blank.

### Authoring surfaces

`/admin/content` (hub: every kind, its status, window and completeness) ·
`/admin/content/:kind` (the editor: rich text, media picker, schedule, publish /
unpublish, versions, revert) · `/admin/content/pages` (static pages) ·
`/admin/content/media` (the library: upload, preview, replace, alt, folder, usage,
safe delete). Hero slides and the daily offer are edited under
`content.merchandising`, the same grant the manager already holds.
