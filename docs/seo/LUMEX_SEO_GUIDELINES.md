# LUMEX SEO Guidelines

Technical reference for the search surface of the LUMEX storefront. It
describes what the code actually does, where each rule lives, and which parts
depend on infrastructure that is not in this repository.

Companion documents:

- [LUMEX_SEO_INDEXING_POLICY.md](LUMEX_SEO_INDEXING_POLICY.md) — what may be
  indexed, per environment, route and URL state.
- [LUMEX_SEO_KEYWORD_MAP.md](LUMEX_SEO_KEYWORD_MAP.md) — which commercial
  directions the pages target and how internal links connect them.

## 1. Single source of truth

`src/lib/seoConfig.ts` owns every technical decision. Pages never build URLs or
indexing rules on their own.

| Export | Responsibility |
| --- | --- |
| `PRODUCTION_ORIGIN` | Approved origin (`VITE_SITE_URL`, https only) with the `https://lumex.am` fallback |
| `PRODUCTION_HOST` | Hostname used by the environment classifier |
| `classifyDeployment` / `isIndexableEnvironment` | production / preview / development / local / test |
| `buildCanonicalUrl` | Canonical URL for the current page (keeps `page` > 1 and `lang=ru` only) |
| `buildLanguageUrl` / `buildLanguageAlternates` | hy / ru / `x-default` alternates |
| `buildLanguageHref` | Relative href for the in-app language switch |
| `getLanguageFromSearch` | Reads `?lang=hy|ru` |
| `hasSeoFilterParams` | Distinguishes filters from sort/page/page size/language/tracking |
| `classifyRoute` / `isIndexableRouteFamily` | Pathname → route family → crawlability |

Consequences that must not be re-implemented elsewhere:

- Every canonical, hreflang, sitemap and JSON-LD URL is absolute on
  `PRODUCTION_ORIGIN`. A preview deployment can never publish itself as
  canonical.
- Unknown production hosts are classified as `preview`, so a staging domain
  stays out of the index until the approved domain points at the build.
- `?lang=ru` is a canonical URL state; `?lang=hy` is normalized away.

## 2. Metadata engine

`usePageSeo()` in `src/lib/seo.ts` is the only writer of head metadata. It
runs on mount and whenever the resolved title, description, canonical,
robots, language, or the router location changes.

Writes, in order:

1. `document.title` — truncated to 60 characters (`truncateSeoText`).
2. `<html lang>` — `hy` or `ru` from the active language.
3. `meta[name=description]` — truncated to 155 characters; removed when a page
   has no description.
4. `meta[name=robots]` — a single directive computed by
   `resolveRobotsDirective()` (see the indexing policy).
5. `meta[name=google-site-verification]` — only when
   `VITE_GOOGLE_SITE_VERIFICATION` is set.
6. `link[rel=canonical]` — `resolveCanonicalUrl(canonical, lang)`, or removed
   when the page intentionally has no canonical (account, checkout, errors).
7. `link[rel=alternate][hreflang=hy|ru|x-default]` — emitted only while the
   page is `index,follow`; removed otherwise so noindex pages never advertise
   alternates.
8. Open Graph and Twitter cards — `og:site_name`, `og:type`, `og:title`,
   `og:description`, `og:url`, `og:image` (+ default 1200×630 dimensions),
   `og:image:alt`, `og:locale`, `og:locale:alternate`, `twitter:card`,
   `twitter:title`, `twitter:description`, `twitter:image`,
   `twitter:image:alt`.
9. Product price metadata — `product:price:amount` / `product:price:currency`
   only for product pages, using the public (discounted) price.
10. JSON-LD — serialized with `safeJsonLdStringify` (escapes `<`, `>`, `&`,
    U+2028/9) and deduplicated by `@type`, so a page can pass Product and
    ProductGroup without emitting two Product blocks. Old tags are removed
    before each write.

Titles are branded through `resolveBrandTitle()` (CMS `titleTemplate`), and the
site name comes from the brand context, so renaming the store in settings
updates every title without code changes.

## 3. Canonical rules

| URL state | Canonical |
| --- | --- |
| `/product/x` (hy) | `https://lumex.am/product/x` |
| `/product/x?lang=ru` | `https://lumex.am/product/x?lang=ru` |
| `/catalog?brand=bosch&sort=price` | `https://lumex.am/catalog` |
| `/category/drills-drivers?page=3` | `https://lumex.am/category/drills-drivers?page=3` |
| `/category/x?page=1` | `https://lumex.am/category/x` |
| Any URL with `utm_*`, `gclid`, `fbclid`, `yclid`, `msclkid`, `ref` | Canonical without them |
| `/wishlist`, `/compare`, `/cart`, checkout, account, auth | No canonical |

Pagination is canonical (`page` > 1); sort, page size, filters, internal search
and tracking parameters are not. Filtered views stay crawlable (links are
followed) but are `noindex,follow`, so each facet never becomes an indexable
duplicate of the category page.

## 4. Language URLs and hreflang

- Armenian is the default and lives on the clean URL.
- Russian self-canonicalizes on `?lang=ru`; it is never canonicalized into the
  Armenian page.
- `LanguageUrlSync` keeps the parameter in history: switching to Russian
  pushes `?lang=ru`, switching back removes it, both via replace navigation.
- `LanguageSwitch` renders real `<a href>` elements with `hreflang` and
  `aria-current`; modified clicks (new tab, new window) are let through so a
  crawler or user can open the language URL directly.
- `useUiStore` and `i18n.ts` prefer `?lang=` over the stored language on first
  load; localStorage remains the fallback for parameterless entry.
- Alternates are reciprocal: `hy`, `ru`, and `x-default` → Armenian. They are
  emitted only on indexable pages, and the sitemaps publish the same pairs.

## 5. Structured data

Built in `src/lib/seo.ts`. Every block is derived from data already shown on
the page or stored in CMS settings; nothing is invented.

| Type | Where | Notes |
| --- | --- | --- |
| `Organization` | Home | Name, production URL, logo, contact point when configured, sameAs links |
| `WebSite` + `SearchAction` | Home | `inLanguage`; search target is `/search?q=` |
| `WebPage` | Home, CMS pages, category, brand, product | `isPartOf` the WebSite, optional `primaryImageOfPage` |
| `BreadcrumbList` | Catalog, category, brand, product, CMS, FAQ, contact | Item URLs are canonical |
| `ItemList` | Catalog, category, brand | Visible product cards only |
| `Brand` | Brand pages | Name, canonical URL, optional logo/description |
| `Product` | Product | Selected-variant SKU/price/availability, crawler-fetchable images |
| `ProductGroup` | Products with variants | `variesBy: sku`, one Offer per variant |
| `Offer` | Inside Product/ProductGroup | AMD, availability from real stock, shipping details from delivery rules |
| `AggregateRating` | Product | Only when real approved reviews exist |
| `FAQPage` | FAQ page | Matches the rendered questions |

Guardrails:

- `costPrice`, supplier data, margins and internal codes never reach JSON-LD.
- `blob:` and `data:` image URLs are dropped (`crawlerImageUrl`); only build
  assets and public files become structured-data or OG images.
- No GTIN, MPN, rating, review count or availability value is synthesized.

## 6. Images

- Rendering goes through `LumexImage` / `studioImages.ts`; SEO only publishes
  absolute, crawler-fetchable URLs on the production origin.
- Product `og:image` is the first image of the selected media set, with the
  branded 1200×630 card as the fallback.
- Alt text comes from the localized product name; decorative art declares
  empty alt text.

## 7. Internal linking and pagination

- Breadcrumbs on catalog, category, brand, product and CMS pages use canonical
  URLs, so crawl paths never accumulate filters.
- Related products, category links and brand links use real routes; no
  JavaScript-only navigation for primary navigation.
- Pagination links (`buildPaginationHref`) preserve the language and pagination
  state and are crawlable anchors; `page=1` is never emitted.
- The internal search (`/search`, `/catalog?q=`) is `noindex,follow` and stays
  out of the sitemaps.

## 8. Admin controls

- **Product form → SEO settings**: per-language meta title and description with
  recommended-length hints (60 / 155) and non-blocking warnings when a field is
  longer than the engine's truncation point. Empty fields fall back to the
  product name and description.
- **Content → SEO**: title template, default description, default OG image,
  hreflang codes and per-path overrides. Overrides are applied by
  `PublicLayout` after the page's own metadata, so they win without breaking
  canonical or robots.
- **Content → Pages / legal**: per-page meta title and description.

## 9. Sitemaps and robots

- `scripts/generate-sitemap.mjs` runs before every build (`prebuild`) and
  writes `public/sitemap.xml` (index) plus
  `public/sitemaps/{pages,categories,brands,products}.xml`.
- Each entry carries `hy`, `ru` and `x-default` alternates; `lastmod`,
  `changefreq` and `priority` are omitted because the demo store has no
  trustworthy timestamps.
- Origins come from `VITE_SITE_URL` (or `SITE_URL`) and must be https; an
  invalid value falls back to `https://lumex.am` with a warning.
- `public/robots.txt` allows crawling and disallows only private and
  transactional areas. `/search` is deliberately crawlable so its `noindex` is
  discoverable, and it is excluded from the sitemaps instead.

## 10. Environments

| Environment | How it is detected | Indexing |
| --- | --- | --- |
| production | Production build on `lumex.am` / `www.lumex.am` | Allowed |
| preview | Production build on any other host, including `*.vercel.app` | `noindex,nofollow` + `X-Robots-Tag` |
| development | Dev server on a non-local host | `noindex,nofollow` |
| local | `localhost`, `127.0.0.1`, `*.local`, no host | `noindex,nofollow` |
| test | `mode === 'test'` | `noindex,nofollow` |

`vercel.json` adds `X-Robots-Tag: noindex, nofollow` for every `*.vercel.app`
host so previews are excluded even before JavaScript runs. If production is
ever served from a `vercel.app` host, that rule must be narrowed first.

## 11. Verification

```bash
npm run guards   # repository hygiene, tokens, i18n parity
npm run lint     # tsc --noEmit
npm test         # unit + integration suites
npm run build    # regenerates sitemaps, then builds dist/
```

Manual spot checks after a change:

1. `view-source` on a production build shows absolute OG images.
2. A preview host returns `X-Robots-Tag` and a `noindex` meta.
3. `/product/<slug>?lang=ru` canonicalizes to itself and lists reciprocal
   alternates.
4. `/catalog?brand=bosch` is `noindex,follow` with the clean canonical.
5. `public/sitemap.xml` lists the four child sitemaps and no private routes.

## 12. Known infrastructure dependencies

The storefront is a client-rendered SPA. The engine above manages the head at
runtime, which is what Google renders. Two limitations remain and are not
solvable in application code alone:

1. Social crawlers and other non-JavaScript fetchers see only the static head
   in `index.html` (brand title, description, absolute OG card) until the app
   hydrates. Page-specific previews for deep links require prerendering or
   server-side rendering.
2. The first HTML response carries no canonical or hreflang; they are injected
   on hydration. Pre-rendered shells for the static routes would make them
   available to non-JS fetchers.

Search Console verification, domain property setup, and Merchant Center
feeds are owner-side steps; only the verification token is wired in code.
