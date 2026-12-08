# LUMEX — Finance & Profitability

> **Management estimates, not accounting.** Every figure in the Finance section is derived from
> real orders, the frozen per-order cost snapshot and the cost inputs the owner enters in
> **Finance → Settings**. Nothing is invented. The output is a management view; it is **not** a tax
> return, invoice or accounting document. The tax mode (VAT payer / turnover tax / none) and every
> rate must be confirmed with the owner's accountant.

The feature is **admin-only** (`finance` capability in `src/lib/permissions.ts`). Managers and
customers cannot open `/admin/finance` or call any finance API function; the side bar hides it and
`requireAuthorizedSession(['admin'])` rejects the call inside the API.

---

## 1. Where the numbers live

| Layer | File | Responsibility |
|---|---|---|
| Pure engine | `src/lib/finance.ts` | Periods, order amounts, aggregation, breakdowns, simulator, free-shipping curve, VAT summary, P&L, inventory, bundles, per-order profit, price warnings |
| Money primitives | `src/lib/pricing.ts` | VAT extraction (`computeIncludedVat`), selling price, rounding to 10 AMD, discount resolution. **Single source for tax math.** |
| API (admin only) | `src/services/mockApiFinance.ts` | `adminGetFinance`, `adminUpdateFinanceSettings`, `adminSimulatePriceChange` |
| Snapshot write | `src/services/mockApi.ts` (`createOrder`) | Freezes `Order.finance` + `OrderItem.cost` at placement time |
| Order page | `src/app/admin/OrderDetailPage.tsx` | Per-order profit card (snapshot-first) |
| Product editor | `src/app/admin/ProductFormPage.tsx` | Loss / low-margin warning at the live retail price |
| CSV import | `src/app/admin/ProductsListPage.tsx` | Import-diff warning list before the import is confirmed |
| UI | `src/app/admin/FinancePage.tsx` + `src/app/admin/finance/*` | Tabs: Overview, Margins, Tools, Reports, Settings |

All money is **AMD integers**. Percentages are rounded to one decimal. Division by zero yields `0`,
never `NaN`; every owner input is clamped by `normalizeFinanceSettings`.

---

## 2. Settings the owner enters (Finance → Settings)

| Setting | Meaning | Default |
|---|---|---|
| `taxMode` | `vat` (prices include VAT), `turnover` (tax on gross revenue), `none` | `vat` |
| `vatRate` | Included VAT rate used when `vat` | 20 |
| `turnoverTaxRate` | Turnover-tax rate when `turnover` | 5 |
| `shippingCostToUs[method]` | What **delivery costs us** per method (Yerevan courier, regions, pickup; legacy `courier` = Yerevan) | 1000 / 1500 / 0 / 1000 |
| `packagingCostPerOrder` | Box/tape/label cost per order | 100 |
| `paymentFeePercent[method]` | Processor / cash-handling fee per payment method, % of order total | 0 on delivery methods, 1.5 on online |
| `acquisitionCostMode` | `per_order` (fixed amount per order) or `monthly` (budget spread over recognised orders) | `per_order` |
| `acquisitionCostPerOrder` / `monthlyAdSpend` | The ad number used by the chosen mode | 0 |
| `fixedMonthlyCosts[]` | Named rows (rent, salaries, hosting, tools, other) with monthly AMD amounts | empty |
| `targetMarginPercent` | Net margin the owner wants; below it an order is **low** | 25 |
| `minProductMarginPercent` | Below this product margin a price is flagged **low** in the editor/import | 10 |
| `returnsAllowancePercent` | Expected returns / write-offs as % of net revenue | 2 |

Saving is audit-logged (`update_finance_settings`, before/after tax mode, rates, packaging, total
fixed costs, target margin, settings version). The finance `vatRate` is **mirrored** into
`StoreSettings.vatRate` (and to `0` for turnover/none) so the storefront VAT notice, invoice and the
snapshot agree. Fixed costs and the monthly ad budget are prorated by `days / 30` for shorter
periods.

---

## 3. Formulas

For one order (all amounts AMD, `T` = order total paid by the customer):

```
taxAmount   = vat ? computeIncludedVat(T, vatRate) : turnover ? round(T * turnoverTaxRate / 100) : 0
netRevenue  = max(0, T - taxAmount)
goodsCost   = Σ round(item.cost) * item.qty          (cost snapshot; current product cost only as fallback)
shippingCost= shippingCostToUs[order.shipping.method]
paymentFee  = round(T * paymentFeePercent[order.payment])
packaging   = packagingCostPerOrder
adCost      = per_order ? acquisitionCostPerOrder : (monthly pool allocated by net revenue)
returns     = round(netRevenue * returnsAllowancePercent / 100)
contribution= netRevenue - goodsCost - shippingCost - paymentFee - packaging - adCost - returns
```

Period totals (`aggregateFinance`):

```
grossRevenue = Σ revenue              netRevenue = Σ netRevenue
cogs         = Σ goodsCost            grossMargin = netRevenue - cogs
fixedCosts   = round(fixedCostsMonthly * days / 30)      (allocated across orders by net revenue)
adCost       = per_order: per-order amounts; monthly: round(monthlyAdSpend * days / 30) pooled
netProfit    = contribution - fixedCosts
AOV          = round(grossRevenue / orders)
costPerOrder = round((shippingCost + paymentFees + packaging + adCost) / orders)
avgContributionPerOrder = round(contribution / orders)
breakEvenOrders = fixedCosts > 0 && avgContribution > 0 ? ceil(fixedCosts / avgContribution) : 0
runRateRevenue  = round(grossRevenue / days * daysInMonth)
runRateNetProfit= round(netProfit / days * daysInMonth)
cancellationRate= percent(cancelledOrders, recognisedOrders + cancelledOrders)
```

**Recognised** orders = everything except `cancelled`, `returned` and refunded orders. Those are
excluded from revenue/COGS/contribution and reported separately (`refunds`, `refundedOrders`,
`cancelledOrders`, `cancellationRate`). Stock and revenue reversal on cancel/return is handled by
the order service, not by the report.

**Wholesale tier discount (Run C).** When a committed order carries
`OrderFinanceSnapshot.wholesaleGroup` / `wholesaleDiscountPercent`, the discount is a
**revenue-side** effect only: the tier multiplier already lowered `order.items[i].price` and
therefore `T` (order total) at placement time, so `netRevenue`, `grossMargin`, VAT and the
payment fee all reflect the discounted amount. It is **never** a change to `OrderItem.cost` or to
any cost input, and applying or editing the tier in **Store settings** never rewrites a historical
`Order.finance` snapshot — those orders keep the group and percentage frozen at their commit time.
Dashboard revenue and AOV therefore stay correct without any new finance metric.

**Wholesale pricing depth (Run D).** The per-SKU absolute overrides
(`Product.wholesalePrice` / `vipPrice`) and the global quantity-based `volumeTiers`
ladder are the **same revenue-side effect** as the Run C percentage: whichever path
fires (override, volume step, or group percent) simply lowers `order.items[i].price`
for that line at placement time, so `T`, `netRevenue`, `grossMargin`, VAT, payment
fee and contribution all follow the discounted amount. They never touch
`OrderItem.cost` or any cost input, and editing an override, a ladder row or the
minimum in Store settings never rewrites a historical `Order.finance` snapshot.
`OrderFinanceSnapshot.wholesalePricingMode` (`percent | volume | override | mixed`)
is recorded as an **explanatory hint only** — it is derived from the per-line
`wholesaleApplied.mode` values at commit and is **never** recomputed on read; the
authoritative record stays the frozen per-line `Order.items[i].price`. The
`wholesaleMinOrderValue` gate is a **customer-checkout** rule only: manual staff
orders (`adminCreateManualOrder`) are **not** min-order-blocked (staff discretion) but
still freeze the discounted line prices and the mode hint exactly like a customer
order. No new finance metric, formula or cost field was introduced.

**Row sums are exact.** Fixed costs and the monthly ad pool are split with the largest-remainder
integer allocation, so `Σ row.netProfit = netProfit`, `Σ row.contribution = contribution` and every
table footer equals its KPI (asserted in `financeApi.test.ts` and `finance.test.ts`).

**Status.** `loss` when `netProfit <= 0`; `low` when the net margin is under
`targetMarginPercent`; otherwise `healthy` (same mapping in `StatusPill` tones).

---

## 4. What each admin surface shows

- **Overview** — period selector (today / 7 / 30 / 90 / custom, previous-period delta), 16 KPI cards
  (gross revenue, net revenue, VAT, COGS, gross margin %, contribution, net profit, fixed costs, AOV,
  orders, cost per order, refunds, cancellation rate, break-even, run-rate, units). Every card drills
  down: it filters the orders table or navigates to `/admin/orders?status=…`. Daily chart (revenue
  bars, contribution line), loss orders, orders table with totals footer, CSV export of exactly those
  rows.
- **Margins** — eight breakdowns: product, category, brand, price band (`<1k`, `1–5k`, `5–10k`,
  `10–20k`, `20–50k`, `50k+`), delivery method, region, coupon, channel (account/guest). Lists:
  loss-making orders and products, products below target margin, best contribution, items where the
  shipping we pay exceeds gross profit.
- **Tools** — (a) price simulator: markup delta globally / per category / per price band → projected
  revenue, contribution, net margin and break-even (read-only; applying still goes through the
  existing bulk markup action); (b) free-shipping recommendation built from real orders
  (`recommendedThreshold` = the 10–80 % affected window with the smallest required order uplift),
  with the full curve; (c) bundle suggestions for sub-1000 AMD items (most frequent partner,
  quantity tier, projected AOV lift).
- **Reports** — 12-month P&L with totals, VAT summary (output VAT, input VAT estimate
  `round(cogs * vatRate / (100 + vatRate))`, turnover tax, net), cash view (paid money in vs variable
  + fixed money out), inventory value at cost / retail and dead stock (no sale in 60 / 90 days),
  supplier purchase list with estimated cost, CSV export and print.
- **Settings** — everything in §2, with the sticky save bar, `aria-live` status and audit trail.

---

## 5. Immutability and privacy

- `Order.finance` (mode, rates, goods cost, shipping, packaging, fee, ad, returns, net revenue, tax,
  contribution, `costEstimated`, `capturedAt`) and `OrderItem.cost` are written **once** at order
  creation. Later price, cost or settings changes never rewrite an old order — proven by
  `finance.test.ts` (“never rewrites an old order …”).
- Orders created before the snapshot existed are derived from current data and flagged
  `costEstimated`; the UI badges them as estimates.
- `costPrice`, `markupPercent`, `internalCode`, `order.finance` and `item.cost` never leave the admin
  surface: `toPublicProduct` / `toPublicOrder` / `redactOrderForRole` strip them, and `check-guards`
  fails the build if a storefront file references them.
- Manager role: operational order data only, no cost, no finance snapshot, no Finance section.

## 6. Limits and next steps

- IndexedDB demo store: one browser profile = one shop. Figures are only as real as the orders and
  cost inputs in that profile.
- Payment fees, shipping cost to us and the ad cost are owner estimates; they are not reconciled
  against bank statements.
- Turnover-tax/VAT output is computed for management insight. It does not model input VAT per
  purchase document, exemptions or carry-forward.
- To move to a real backend, keep the API surface (`adminGetFinance`, `adminUpdateFinanceSettings`,
  `adminSimulatePriceChange`) and compute the same report server-side from the order snapshot table;
  `docs/API_CONTRACT.md` describes the swap.
