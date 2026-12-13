# LUMEX SEO Indexing Policy

Defines what search engines may index, how conflicts are resolved, and which
URL states are treated as the same page. Implemented by
`resolveRobotsDirective()` in `src/lib/seo.ts` on top of
`src/lib/seoConfig.ts`.

## 1. Precedence

The first matching rule wins:

1. **Environment** — a non-approved deployment is `noindex,nofollow`.
2. **Route family** — a non-indexable family stays out; internal search keeps
   `follow` so product links are still discovered.
3. **Department of the page** — a page that explicitly requests
   `noindex,nofollow` keeps it (404, 403, errors).
4. **Filters** — a faceted or filtered view of an indexable page downgrades to
   `noindex,follow`.
5. **Default** — `index,follow`.

Hreflang alternates are only emitted at step 5. A page that ends up
`noindex,follow` keeps its canonical but loses its alternates, so the index
never receives a contradictory language signal.

## 2. Environment matrix

| Environment | Detection | Robots | HTTP header |
| --- | --- | --- | --- |
| production (`lumex.am`, `www.lumex.am`) | Production build on the approved host | per route | none |
| preview (`*.vercel.app`, unknown hosts) | Production build on any other host | `noindex,nofollow` | `X-Robots-Tag: noindex, nofollow` |
| development | Dev server, non-local host | `noindex,nofollow` | none |
| local | `localhost`, `127.0.0.1`, `*.local`, empty host | `noindex,nofollow` | none |
| test | `mode === 'test'` | `noindex,nofollow` | none |

The header lives in `vercel.json` (`headers[].has[].type: "host"`). The meta
tag is the backstop for hosts the header cannot enumerate.

## 3. Route family matrix

| Family | Example | Production | Preview / local | In sitemap |
| --- | --- | --- | --- | --- |
| home | `/` | index,follow | noindex,nofollow | yes |
| catalog | `/catalog` | index,follow | noindex,nofollow | yes |
| category | `/category/drills-drivers` | index,follow | noindex,nofollow | yes |
| brands | `/brands` | index,follow | noindex,nofollow | yes |
| brand | `/brand/bosch` | index,follow | noindex,nofollow | yes |
| product | `/product/bosch-drills-drivers-1` | index,follow | noindex,nofollow | yes (active only) |
| editorial | `/faq`, `/contact`, `/page/about`, `/legal/*` | index,follow | noindex,nofollow | static pages only |
| search | `/search`, `/catalog?q=` | noindex,follow | noindex,nofollow | no |
| commerce | `/cart`, `/checkout`, `/invoice`, `/payment-simulator`, `/order-confirmation`, `/track-order`, `/wishlist`, `/compare` | noindex,nofollow | noindex,nofollow | no |
| account | `/account/*` | noindex,nofollow | noindex,nofollow | no |
| auth | `/login`, `/register`, `/forgot-password`, `/403` | noindex,nofollow | noindex,nofollow | no |
| admin | `/admin/*` | noindex,nofollow | noindex,nofollow | no |
| internal | any unmatched path | noindex,nofollow | noindex,nofollow | no |

Unknown paths resolve to `internal` and are therefore never indexed, which
also covers future routes that are added without updating this document.

Sitemap membership is additionally filtered by data: only `active` products
and the seeded brand/category set are emitted, and `/search`, `/wishlist` and
`/compare` are excluded by policy.

## 4. URL state matrix

| State | Indexable | Canonical |
| --- | --- | --- |
| `?lang=ru` | yes (self-canonical) | keeps `?lang=ru` |
| `?lang=hy` | yes | parameter removed |
| `?sort=`, `?pageSize=`, `?view=` | yes | parameter removed |
| `?page=2` … | yes | keeps `page` |
| `?page=1` | yes | `page` removed |
| `?brand=`, `?category=`, `?spec=`, `?minPrice=`, `?maxPrice=`, `?inStock=`, `?discounted=` | noindex,follow | parameter removed |
| `?q=` | noindex,follow | parameter removed |
| `utm_*`, `gclid`, `fbclid`, `yclid`, `msclkid`, `ref` | unchanged by tracking alone | parameters removed |
| Any hash | unchanged | not part of the canonical |

Tracking parameters never change the robots directive; a tracked link to an
otherwise indexable page still returns `index,follow` with a clean canonical.

## 5. Pagination

- `page` is a crawlable, canonical URL state; the classic duplicate-content
  risk is handled by canonicalizing each page to itself.
- Pagination links are real anchors and preserve the active language.
- No `rel=next/prev` (deprecated by Google); the canonical chain is enough.

## 6. Language policy

- Armenian is primary; `x-default` points at the Armenian URL.
- Russian pages are not canonicalized into Armenian and are not redirected.
- Sitemaps publish the same `hy` / `ru` / `x-default` triplet as the pages, so
  the two signals cannot drift.
- `?lang=` values other than `hy`/`ru` are ignored (falls back to the stored
  language), so no arbitrary parameter can create an indexable variant.

## 7. robots.txt

```
User-agent: *
Allow: /

Disallow: /admin
Disallow: /account
Disallow: /checkout
Disallow: /cart
Disallow: /invoice
Disallow: /payment-simulator
Disallow: /order-confirmation
Disallow: /track-order
Disallow: /login
Disallow: /register
Disallow: /forgot-password
Disallow: /dev/

Sitemap: https://lumex.am/sitemap.xml
```

`/search` is intentionally not disallowed: a blocked URL cannot be crawled, so
its `noindex` would never be seen. It is kept out of the sitemaps instead.

If the production origin changes, update the sitemap line by hand or regenerate
the file with `npm run build` after setting `VITE_SITE_URL`.

## 8. Structured-data exposure

- Cost, supplier, margin and internal-code data are never published.
- `blob:` / `data:` images are dropped from structured data and OG tags, since
  crawlers cannot fetch them.
- Availability is derived from live stock and the delivery rules, never
  hardcoded.
- Ratings and review counts appear only when real approved reviews exist.

## 9. Index hygiene checklist for new routes

When adding a route:

1. Add it to `classifyRoute` in `src/lib/seoConfig.ts` and decide its family.
2. If it is commercial and crawlable, add it to `INDEXABLE_FAMILIES`.
3. Emit `usePageSeo` with a canonical (or `null` for private pages).
4. Add it to `PAGES` in `scripts/generate-sitemap.mjs` only if it is static,
   public and indexable.
5. Add `Disallow` to `public/robots.txt` only for private areas.
6. If it accepts filters, keep them in `hasSeoFilterParams` semantics.

## 10. Known limits

- The meta robots tag is the authority; the preview `X-Robots-Tag` covers
  `*.vercel.app` hosts only. A custom staging domain relies on the runtime
  classification, which marks any non-approved production host as a preview.
- Because the app is client-rendered, the first HTML response carries no
  page-specific robots or canonical. Crawlers that execute JavaScript see the
  correct values; non-JS fetchers see the static brand head. Pre-rendering is
  the infrastructure follow-up.
