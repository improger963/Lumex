# LUMEX merchandising & recommendation architecture

Single reference for how the storefront decides *what to show* and *what it is
allowed to call it*. Replaces the per-surface sort rules that previously lived
inside individual components.

## Scope

In scope: which products a rail, a bundle or a recommendation list contains, and
which claim the label may make about them.

Out of scope and untouched: pricing (`src/lib/pricing.ts`), promotions
(`src/lib/promotions.ts`), inventory, delivery, finance, cart and order
integrity. Merchandising selects products; it never computes a price.

## The engine

| Module | Responsibility |
| --- | --- |
| `src/lib/merchandising.ts` | Rail intent → query / id list, plus the claim the label may make. `planRail()` is the only entry point. |
| `src/lib/recommendations.ts` | Pure ranking of one product against candidates, plus co-purchase and units-sold aggregation over order lines. |
| `src/services/mockApi.ts` | The read boundary: `getRelatedProducts`, `getFrequentlyBoughtTogether`, `getBestSellerProducts`. |
| `src/hooks/useProducts.ts`, `src/hooks/useProduct.ts` | TanStack Query wrappers (`useBestSellers`, `useFrequentlyBoughtTogether`). |
| `src/lib/queryKeys.ts` | Keys plus central invalidation on product / stock / price / discount / promo / order events. |

Nothing in `src/app` or `src/components` inspects `ProductRailBlock.source`.
Components render a `RailPlan`.

## Claim taxonomy

Every rail states what kind of evidence stands behind its label.

| Claim | Meaning | Sources |
| --- | --- | --- |
| `observed` | Derived from verified order lines | `bestsellers` |
| `descriptive` | A plain ordering fact, no behaviour implied | `new`, `discounted` |
| `editorial` | A human picked these, nothing more | `curated` (CMS `manual`) |

`MERCHANDISING_SOURCES` carries the fallback label key, the provenance chip key
and the "view all" destination for each source. A new source must declare a claim
in this table before it can be rendered.

## Rail outcomes

`planRail(rail, { hasObservedSales })` returns `{ source, claim, labelKey,
badgeKey, href, titleOverridden, ids, params, hide }`.

| CMS `source` | Rendered as | Data path | Hides when |
| --- | --- | --- | --- |
| `manual` | curated list, badge «Խմբագրական ընտրություն» | `getProductsByIds` | `productIds` is empty |
| `new` | newest first | `getProducts({ sort: 'new' })` | the feed returns nothing (single-rail case) |
| `discounted` | deepest live discount first | `getProducts({ sort: 'featured', discounted: true })` | the feed returns nothing (single-rail case) |
| `popular` | units sold, badge «Ըստ վաճառքի տվյալների» | `getBestSellerProducts` | no verified sales, or fewer than 4 products sold |

`titleOverridden` is the safety valve: a CMS title that asserts popularity is
ignored when `hasObservedSales` is false, so a headline can never outrun the
data. Hidden rails also leave the tab strip, so the section is not advertised at
all.

Curated rails are never labelled as best-sellers, and the best-seller rail is
never served by a discount sort.

## Related products

`rankRelated(target, candidates, limit)` scores each candidate and returns
strongest evidence first:

| Signal | Weight |
| --- | --- |
| Same category | 40 |
| Same brand | 24 |
| Per shared spec value (same dimension, equal value), capped | 10 each, 30 total |
| Per shared spec dimension (equal key, different value), capped | 3 each, 9 total |
| Price within ±35 % of the target | 6 |

Ties break on product id, so the same catalog always produces the same rail.
Candidates with no shared signal score 0 and only fill a short list.

## Co-purchase and best sellers

Both are derived from order lines, and both exclude `cancelled` and `returned`
orders.

- `getFrequentlyBoughtTogether(productId, limit)` counts the **distinct orders**
  in which another product appeared with the target. Quantity is irrelevant —
  the question is "do these get bought together", not "how many units moved".
  A pair qualifies only from `MIN_CO_PURCHASE_ORDERS` (2) separate orders.
  Below that bar the result is `basis: 'category'`: same-category, in-stock
  products ranked by `rankRelated`, which the product page renders under a
  neutral heading instead of the co-purchase one.
- `getBestSellerProducts(limit)` ranks by units sold across non-reversed orders.
  Fewer than `MIN_BEST_SELLER_PRODUCTS` (4) sold products returns
  `basis: 'none'`, and the homepage rail removes itself.

There is no synthetic popularity source anywhere: no seeded ranking, no rating
proxy, no "sponsored" boost. If the business later wants sponsored placement it
must arrive as an explicit, labelled source with its own claim.

## Honesty rules

1. Never label an editorial selection as best-selling.
2. Never publish a popularity claim from a discount or recency sort.
3. Never show a co-purchase claim without an order-derived pair.
4. Never expose an order count as a marketing number; the count decides the
   label, it does not become copy.
5. Prefer hiding a section to showing it with an unsupported claim.
6. Compatibility claims require a compatibility model; until one exists, related
   products are labelled as related.

## Blocked dependencies

These are recorded rather than approximated:

- **No compatibility data.** `Product` has no fitment/accessory relationships, so
  cross-selling is presented as related, never as "works with" or "compatible".
- **No catalog best-seller sort.** `ProductSort` has no `bestsellers` option and
  the filter pipeline does not receive order data, so the rail's "view all"
  opens `/catalog` rather than promising a ranked list it cannot serve.
- **Thin demo order history.** The seed ships 50 orders whose baskets rarely
  repeat a pair, so the co-purchase path is exercised but stays below the
  two-order bar on most products; the UI correctly falls back to the category
  panel.
- **No bundles as a first-class entity.** The product page adds items to the cart
  individually at their resolved prices. There is no bundle object, no bundle
  price and no bundle promotion — and none is simulated.
- **No analytics pipeline.** Exposure and click-through per rail cannot be
  measured yet, so ranking cannot be tuned on evidence.

Unblocking any of these means adding a data source first, then a claim to
`MERCHANDISING_SOURCES` — in that order.

## Extending

To add a source (for example a scoped category rail):

1. Add the source and its claim to `MerchandisingSource` / `MERCHANDISING_SOURCES`.
2. Teach `planRail` how to resolve it (ids, params, or a dedicated feed).
3. Add an i18n label key in both `hy` and `ru`.
4. Extend `src/lib/__tests__/merchandising.test.ts` with the hide/claim cases.
5. Keep the CMS vocabulary (`ProductRailBlock.source`) as input only — do not add
   a second switch in a component.
