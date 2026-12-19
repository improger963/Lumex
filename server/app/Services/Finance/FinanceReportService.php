<?php

namespace App\Services\Finance;

use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Models\InventoryBalance;
use App\Models\Order;
use App\Models\Product;
use App\Services\Settings\StoreSettingsService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * The authoritative admin profitability report (§4 finance). This is the server
 * port of the storefront finance engine: it derives every money figure from real
 * orders (frozen item snapshots + the receivable COGS) and the owner's finance
 * settings — nothing is invented, and no browser-side business engine is involved.
 *
 * Money crosses the edge in major units (minor / 100); counts stay integers. The
 * projection is deliberately snapshot-first: an order's stored item cost and tax
 * always win, and only orders without a stored cost are flagged `costEstimated`
 * rather than silently back-filled from current catalog data.
 */
final class FinanceReportService
{
    private const DAY_MS = 86_400_000;

    private const BAND_LABELS = [
        'lt1k' => ['hy' => 'Մինչև 1 000 ֏', 'ru' => 'До 1 000 ֏'],
        '1to5k' => ['hy' => '1 000–5 000 ֏', 'ru' => '1 000–5 000 ֏'],
        '5to10k' => ['hy' => '5 000–10 000 ֏', 'ru' => '5 000–10 000 ֏'],
        '10to20k' => ['hy' => '10 000–20 000 ֏', 'ru' => '10 000–20 000 ֏'],
        '20to50k' => ['hy' => '20 000–50 000 ֏', 'ru' => '20 000–50 000 ֏'],
        'gt50k' => ['hy' => '50 000 ֏ և ավելի', 'ru' => '50 000 ֏ и выше'],
    ];

    private const CHANNEL_LABELS = [
        'account' => ['hy' => 'Գրանցված հաճախորդ', 'ru' => 'Зарегистрированный клиент'],
        'guest' => ['hy' => 'Հյուր', 'ru' => 'Гость'],
    ];

    private const BUCKETS = ['product', 'category', 'brand', 'priceBand', 'shippingMethod', 'region', 'coupon', 'channel'];

    public function __construct(
        private readonly StoreSettingsService $settings,
    ) {}

    /**
     * @param  array<string,mixed>|int|string|null  $period  'today' | int days | {from,to}
     * @return array<string,mixed> the FinanceReport projection
     */
    public function report(array|int|string|null $period = 30): array
    {
        $now = Carbon::now();
        $finance = $this->financeSettings();
        [$fromKey, $toKey, $days] = $this->resolveRange($period, $now);
        [$prevFromKey, $prevToKey] = $this->previousRange($fromKey, $toKey, $days);
        $daysInMonth = $now->daysInMonth;

        $scope = $this->loadScope($fromKey, $toKey);
        $prevScope = $this->loadScope($prevFromKey, $prevToKey);

        $current = $this->aggregate($scope, $finance, $days, $daysInMonth);
        $previous = $this->aggregate($prevScope, $finance, $days, $daysInMonth);

        $dimensions = $this->buildDimensions($current['recognized'], $finance, $current['amountsById']);

        return [
            'period' => $period,
            'range' => $this->rangePayload($fromKey, $toKey, $days, $prevFromKey, $prevToKey),
            'current' => $current['kpis'],
            'previous' => $previous['kpis'],
            'orders' => $current['rows'],
            'chart' => $this->buildDailyChart($current['recognized'], $current['amountsById'], $fromKey, $toKey),
            'dimensions' => $dimensions,
            'alerts' => $this->buildAlerts($current['rows'], $dimensions, $finance),
            'monthlyPnl' => $this->buildMonthlyPnl($finance, $now),
            'vat' => $this->buildVatSummary($current['kpis'], $finance),
            'inventory' => $this->buildInventory($now),
            'supplierList' => $this->buildSupplierList(),
            'cash' => $this->buildCashView($current['kpis'], $current['recognized']),
            'freeShipping' => $this->recommendFreeShipping($scope, $current['kpis'], $finance),
            'bundles' => $this->buildBundles($current['recognized']),
            'settings' => $finance,
            'generatedAt' => $now->toIso8601String(),
        ];
    }

    /**
     * Read-only what-if markup simulation (§4). It never writes prices — it
     * projects the period's contribution and break-even if the owner shifted
     * prices by `markupDeltaPercent`, scoped to every line / one category / one
     * price band. Derived from the same recognized-order scope as the report, so
     * nothing is invented and no browser-side engine is involved.
     *
     * @param  array<string,mixed>  $input  {scope, categoryId?, band?, markupDeltaPercent}
     * @return array<string,mixed> the FinanceSimulatorResult projection
     */
    public function simulate(array|int|string|null $period, array $input): array
    {
        $now = Carbon::now();
        $finance = $this->financeSettings();
        [$fromKey, $toKey, $days] = $this->resolveRange($period, $now);
        $daysInMonth = $now->daysInMonth;

        $scope = $this->loadScope($fromKey, $toKey);
        $current = $this->aggregate($scope, $finance, $days, $daysInMonth);
        $kpis = $current['kpis'];

        $scopeKind = (string) ($input['scope'] ?? 'all');
        $categoryId = isset($input['categoryId']) ? (string) $input['categoryId'] : null;
        $band = isset($input['band']) ? (string) $input['band'] : null;
        $delta = is_numeric($input['markupDeltaPercent'] ?? null) ? (float) $input['markupDeltaPercent'] : 0.0;

        $deltaGross = 0.0;
        $affectedLines = 0;
        $affectedProducts = [];

        foreach ($current['recognized'] as $order) {
            foreach ($order['items'] as $item) {
                $price = (float) $item['price'];
                $inScope = $scopeKind === 'all'
                    || ($scopeKind === 'category' && $categoryId !== null && ($item['categoryId'] ?? null) === $categoryId)
                    || ($scopeKind === 'band' && $band !== null && $this->priceBand($price) === $band);
                if (! $inScope) {
                    continue;
                }
                $nextPrice = $price > 0 ? max(10.0, $this->roundToNearest10($price * (1 + $delta / 100))) : $price;
                $deltaGross += ($nextPrice - $price) * (float) $item['qty'];
                $affectedLines += 1;
                $affectedProducts[(string) $item['productId']] = true;
            }
        }

        $taxRate = $kpis['grossRevenue'] > 0 ? $kpis['taxAmount'] / $kpis['grossRevenue'] : 0.0;
        $feeRate = $kpis['grossRevenue'] > 0 ? $kpis['paymentFees'] / $kpis['grossRevenue'] : 0.0;
        $netDelta = round($deltaGross * (1 - $taxRate));
        $feeDelta = round($deltaGross * $feeRate);
        $projectedRevenue = $kpis['grossRevenue'] + $deltaGross;
        $projectedNetRevenue = $kpis['netRevenue'] + $netDelta;
        $projectedContribution = $kpis['contribution'] + $netDelta - $feeDelta;
        $projectedNetProfit = $projectedContribution - $kpis['fixedCosts'];
        $projectedAvg = $kpis['orders'] > 0 ? $projectedContribution / $kpis['orders'] : 0.0;
        $projectedBreakEven = $kpis['fixedCosts'] > 0 && $projectedAvg > 0
            ? (int) ceil($kpis['fixedCosts'] / $projectedAvg)
            : 0;

        return [
            'affectedLines' => $affectedLines,
            'affectedProducts' => count($affectedProducts),
            'currentRevenue' => $kpis['grossRevenue'],
            'projectedRevenue' => round($projectedRevenue),
            'revenueDelta' => round($deltaGross),
            'currentContribution' => $kpis['contribution'],
            'projectedContribution' => round($projectedContribution),
            'contributionDelta' => round($projectedContribution - $kpis['contribution']),
            'currentBreakEvenOrders' => $kpis['breakEvenOrders'],
            'projectedBreakEvenOrders' => $projectedBreakEven,
            'currentNetMarginPercent' => $kpis['netMarginPercent'],
            'projectedNetMarginPercent' => $this->percent($projectedNetProfit, $projectedNetRevenue),
        ];
    }

    // ── settings & period ───────────────────────────────────────────────────

    /** @return array<string,mixed> */
    private function financeSettings(): array
    {
        $doc = $this->settings->document();

        return is_array($doc['finance'] ?? null) ? $doc['finance'] : [];
    }

    /** @return array{0:string, 1:string, 2:int} */
    private function resolveRange(array|int|string|null $period, Carbon $now): array
    {
        $today = $now->toDateString();

        if (is_array($period)) {
            $from = $this->dateOr($period['from'] ?? null, $today);
            $to = $this->dateOr($period['to'] ?? null, $today);

            return [$from <= $to ? $from : $to, $from <= $to ? $to : $from, $this->diffDays($from, $to) + 1];
        }

        if ($period === 'today' || $period === null) {
            return [$today, $today, 1];
        }

        $days = max(1, min(3660, (int) $period));
        $from = Carbon::parse($today)->subDays($days - 1)->toDateString();

        return [$from, $today, $days];
    }

    /** @return array{0:string, 1:string} */
    private function previousRange(string $fromKey, string $toKey, int $days): array
    {
        $prevTo = Carbon::parse($fromKey)->subDay()->toDateString();
        $prevFrom = Carbon::parse($prevTo)->subDays($days - 1)->toDateString();

        return [$prevFrom, $prevTo];
    }

    private function dateOr(mixed $value, string $fallback): string
    {
        if (! is_string($value) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            return $fallback;
        }

        return $value;
    }

    private function diffDays(string $from, string $to): int
    {
        return (int) Carbon::parse($from)->diffInDays(Carbon::parse($to));
    }

    // ── order loading ───────────────────────────────────────────────────────

    /** @return list<array<string,mixed>> */
    private function loadScope(string $fromKey, string $toKey): array
    {
        $orders = Order::query()
            ->with(['items', 'addresses'])
            ->whereBetween('placed_at', [$fromKey.' 00:00:00', $toKey.' 23:59:59'])
            ->get();

        // OrderItem carries no product relation — resolve the catalog metadata
        // (name, category, brand) from a single keyed Product lookup instead of
        // inventing it on the item snapshot.
        $productIds = $orders->flatMap(fn (Order $order) => $order->items->pluck('product_id')->filter())->unique()->values()->all();
        $products = $productIds === []
            ? collect()
            : Product::query()->with(['category', 'brand', 'translations'])->whereIn('id', $productIds)->get()->keyBy('id');

        return $orders->map(fn (Order $order): array => $this->orderView($order, $products))->all();
    }

    /** @param  Collection<int,Product>  $products */
    private function orderView(Order $order, $products): array
    {
        $items = $order->items->map(function ($item) use ($products): array {
            $product = $item->product_id === null ? null : $products->get($item->product_id);

            return [
                'productId' => (string) $item->product_id,
                'qty' => (float) $item->quantity,
                'price' => $this->major((int) $item->unit_applied_minor),
                'gross' => $this->major((int) $item->line_total_minor),
                'cost' => $item->cost_minor === null ? null : $this->major((int) $item->cost_minor),
                'productName' => [
                    'hy' => (string) ($product?->translationValue('name', 'hy') ?? $item->name_hy ?? ''),
                    'ru' => (string) ($product?->translationValue('name', 'ru') ?? $item->name_ru ?? ''),
                ],
                'productPrice' => $product?->base_price_minor === null ? null : $this->major((int) $product->base_price_minor),
                'categoryId' => $product?->category_id === null ? null : (string) $product->category_id,
                'categoryName' => [
                    'hy' => (string) ($product?->category?->translationValue('name', 'hy') ?? ''),
                    'ru' => (string) ($product?->category?->translationValue('name', 'ru') ?? ''),
                ],
                'brandId' => $product?->brand_id === null ? null : (string) $product->brand_id,
                'brandName' => (string) ($product?->brand?->name ?? ''),
            ];
        })->values()->all();

        return [
            'id' => (string) $order->id,
            'createdAt' => optional($order->placed_at ?? $order->created_at)?->toIso8601String() ?? '',
            'dateKey' => ($order->placed_at ?? $order->created_at)?->toDateString() ?? '',
            'status' => $order->status instanceof OrderStatus ? $order->status->value : (string) $order->status,
            'paymentStatus' => $order->payment_status instanceof OrderPaymentStatus ? $order->payment_status->value : (string) $order->payment_status,
            'revenue' => $this->major((int) $order->total_minor),
            'taxAmount' => $this->major((int) $order->tax_minor),
            'shippingCharged' => $this->major((int) $order->delivery_fee_minor),
            'shippingMethod' => (string) $order->delivery_method,
            'region' => (string) ($order->addresses->first()?->region ?? ''),
            'paymentMethod' => (string) $order->payment_method,
            'couponCode' => $order->coupon_code,
            'userId' => $order->user_id === null ? null : (string) $order->user_id,
            'items' => $items,
        ];
    }

    // ── per-order amounts ───────────────────────────────────────────────────

    /**
     * Resolves the money amounts of one order. The stored item cost and tax always
     * win; an order with no costed line is flagged estimated rather than back-filled.
     *
     * @param  array<string,mixed>  $order
     * @param  array<string,mixed>  $finance
     * @return array<string,mixed>
     */
    private function orderAmounts(array $order, array $finance): array
    {
        $total = max(0.0, (float) $order['revenue']);
        $cogs = 0.0;
        $costEstimated = false;
        foreach ($order['items'] as $item) {
            $cost = $item['cost'];
            if (is_numeric($cost) && (float) $cost >= 0) {
                $cogs += (float) $cost * max(0, (int) round((float) $item['qty']));
            } else {
                $costEstimated = true;
            }
        }

        $taxMode = (string) ($finance['taxMode'] ?? 'none');
        $taxAmount = $taxMode === 'none'
            ? 0.0
            : ($order['taxAmount'] !== null ? (float) $order['taxAmount'] : $this->taxForTotal($total, $finance));
        $netRevenue = max(0.0, $total - $taxAmount);
        $shippingCost = (float) ($finance['shippingCostToUs'][$order['shippingMethod']] ?? 0);
        $paymentFee = $this->paymentFeeFor($total, (string) $order['paymentMethod'], $finance);
        $packagingCost = (float) ($finance['packagingCostPerOrder'] ?? 0);
        $adCost = ($finance['acquisitionCostMode'] ?? 'per_order') === 'per_order'
            ? (float) ($finance['acquisitionCostPerOrder'] ?? 0)
            : 0.0;
        $returnsProvision = round($netRevenue * (float) ($finance['returnsAllowancePercent'] ?? 0) / 100);

        return [
            'revenue' => $total,
            'netRevenue' => $netRevenue,
            'taxAmount' => $taxAmount,
            'cogs' => $cogs,
            'shippingCost' => $shippingCost,
            'paymentFee' => $paymentFee,
            'packagingCost' => $packagingCost,
            'adCost' => $adCost,
            'returnsProvision' => $returnsProvision,
            'contribution' => $netRevenue - $cogs - $shippingCost - $paymentFee - $packagingCost - $adCost - $returnsProvision,
            'costEstimated' => $costEstimated,
        ];
    }

    private function taxForTotal(float $total, array $finance): float
    {
        if ($total <= 0) {
            return 0.0;
        }
        $mode = (string) ($finance['taxMode'] ?? 'none');
        if ($mode === 'vat') {
            $rate = (float) ($finance['vatRate'] ?? 0);

            // Included VAT: the price already carries the tax.
            return $rate > 0 ? round($total * $rate / (100 + $rate)) : 0.0;
        }
        if ($mode === 'turnover') {
            return round($total * (float) ($finance['turnoverTaxRate'] ?? 0) / 100);
        }

        return 0.0;
    }

    private function paymentFeeFor(float $total, string $method, array $finance): float
    {
        $rate = (float) ($finance['paymentFeePercent'][$method] ?? 0);
        if ($total <= 0 || $rate <= 0) {
            return 0.0;
        }

        return round($total * $rate / 100);
    }

    /** A recognized order contributes revenue: not cancelled, not refunded. */
    private function isRecognized(array $order): bool
    {
        return $order['status'] !== OrderStatus::Cancelled->value
            && ! in_array($order['paymentStatus'], [OrderPaymentStatus::Refunded->value, OrderPaymentStatus::PartiallyRefunded->value], true);
    }

    // ── aggregation ─────────────────────────────────────────────────────────

    /**
     * @param  list<array<string,mixed>>  $scope
     * @param  array<string,mixed>  $finance
     * @return array{rows: list<array<string,mixed>>, kpis: array<string,mixed>, recognized: list<array<string,mixed>>, amountsById: array<string,array<string,mixed>>, fixed: float}
     */
    private function aggregate(array $scope, array $finance, int $days, int $daysInMonth): array
    {
        $safeDays = max(1, $days);
        $fixedMonthly = $this->fixedCostsMonthly($finance);
        $fixed = round($fixedMonthly * $safeDays / 30);

        $recognized = array_values(array_filter($scope, fn (array $order): bool => $this->isRecognized($order)));
        $amountsById = [];
        $base = [];
        foreach ($recognized as $order) {
            $amounts = $this->orderAmounts($order, $finance);
            $amountsById[(string) $order['id']] = $amounts;
            $base[] = ['order' => $order, 'amounts' => $amounts];
        }

        // A monthly ad budget is spread across recognized orders by net revenue.
        $monthlyAd = ($finance['acquisitionCostMode'] ?? 'per_order') === 'monthly'
            ? round((float) ($finance['monthlyAdSpend'] ?? 0) * $safeDays / 30)
            : 0.0;
        if ($monthlyAd > 0 && $base !== []) {
            $pool = $this->allocateInteger($monthlyAd, array_map(fn (array $row): float => max(1.0, $row['amounts']['netRevenue']), $base));
            foreach ($base as $index => $row) {
                $base[$index]['amounts']['adCost'] += $pool[$index];
                $base[$index]['amounts']['contribution'] -= $pool[$index];
            }
        }

        $fixedAlloc = $fixed > 0 && $base !== []
            ? $this->allocateInteger($fixed, array_map(fn (array $row): float => max(1.0, $row['amounts']['netRevenue']), $base))
            : array_map(static fn (): float => 0.0, $base);

        $rows = [];
        foreach ($base as $index => $row) {
            $amounts = $row['amounts'];
            $netProfit = $amounts['contribution'] - $fixedAlloc[$index];
            $netMarginPercent = $this->percent($netProfit, $amounts['netRevenue']);
            $rows[] = [
                'id' => (string) $row['order']['id'],
                'createdAt' => $row['order']['createdAt'],
                'orderStatus' => $row['order']['status'],
                'paymentStatus' => $row['order']['paymentStatus'],
                'revenue' => $amounts['revenue'],
                'netRevenue' => $amounts['netRevenue'],
                'taxAmount' => $amounts['taxAmount'],
                'cogs' => $amounts['cogs'],
                'shippingCharged' => (float) $row['order']['shippingCharged'],
                'shippingCost' => $amounts['shippingCost'],
                'paymentFee' => $amounts['paymentFee'],
                'packagingCost' => $amounts['packagingCost'],
                'adCost' => $amounts['adCost'],
                'returnsProvision' => $amounts['returnsProvision'],
                'contribution' => $amounts['contribution'],
                'allocatedFixed' => $fixedAlloc[$index],
                'netProfit' => $netProfit,
                'netMarginPercent' => $netMarginPercent,
                'contributionPercent' => $this->percent($amounts['contribution'], $amounts['netRevenue']),
                'profitStatus' => $this->profitStatus($netProfit, $netMarginPercent, $finance),
                'costEstimated' => $amounts['costEstimated'],
            ];
        }

        $sum = function (callable $pick) use ($rows): float {
            return array_sum(array_map($pick, $rows));
        };

        $kpis = $this->emptyKpis($safeDays, $fixed);
        $kpis['grossRevenue'] = $sum(fn (array $r): float => $r['revenue']);
        $kpis['netRevenue'] = $sum(fn (array $r): float => $r['netRevenue']);
        $kpis['taxAmount'] = $sum(fn (array $r): float => $r['taxAmount']);
        $kpis['cogs'] = $sum(fn (array $r): float => $r['cogs']);
        $kpis['shippingRevenue'] = $sum(fn (array $r): float => $r['shippingCharged']);
        $kpis['shippingCost'] = $sum(fn (array $r): float => $r['shippingCost']);
        $kpis['paymentFees'] = $sum(fn (array $r): float => $r['paymentFee']);
        $kpis['packagingCost'] = $sum(fn (array $r): float => $r['packagingCost']);
        $kpis['adCost'] = $sum(fn (array $r): float => $r['adCost']);
        $kpis['returnsProvision'] = $sum(fn (array $r): float => $r['returnsProvision']);
        $kpis['contribution'] = $sum(fn (array $r): float => $r['contribution']);
        $kpis['fixedCosts'] = $fixed;
        $kpis['orders'] = count($rows);
        $kpis['units'] = array_sum(array_map(
            fn (array $order): float => array_sum(array_map(fn (array $i): float => max(0.0, (float) $i['qty']), $order['items'])),
            $recognized,
        ));

        $kpis['grossMargin'] = $kpis['netRevenue'] - $kpis['cogs'];
        $kpis['grossMarginPercent'] = $this->percent($kpis['grossMargin'], $kpis['netRevenue']);
        $kpis['contributionMarginPercent'] = $this->percent($kpis['contribution'], $kpis['netRevenue']);
        $kpis['netProfit'] = $kpis['contribution'] - $fixed;
        $kpis['netMarginPercent'] = $this->percent($kpis['netProfit'], $kpis['netRevenue']);
        $kpis['aov'] = $kpis['orders'] > 0 ? round($kpis['grossRevenue'] / $kpis['orders']) : 0.0;
        $kpis['costPerOrder'] = $kpis['orders'] > 0
            ? round(($kpis['shippingCost'] + $kpis['paymentFees'] + $kpis['packagingCost'] + $kpis['adCost']) / $kpis['orders'])
            : 0.0;
        $kpis['avgContributionPerOrder'] = $kpis['orders'] > 0 ? round($kpis['contribution'] / $kpis['orders']) : 0.0;
        $kpis['avgNetProfitPerOrder'] = $kpis['orders'] > 0 ? round($kpis['netProfit'] / $kpis['orders']) : 0.0;
        $kpis['breakEvenOrders'] = $fixed > 0 && $kpis['avgContributionPerOrder'] > 0
            ? (int) ceil($fixed / $kpis['avgContributionPerOrder'])
            : 0;
        $kpis['runRateRevenue'] = round(($kpis['grossRevenue'] / $safeDays) * $daysInMonth);
        $kpis['runRateNetProfit'] = round(($kpis['netProfit'] / $safeDays) * $daysInMonth);

        $refunds = 0.0;
        $refundedOrders = 0;
        $cancelledOrders = 0;
        foreach ($scope as $order) {
            $refunded = $order['paymentStatus'] === OrderPaymentStatus::Refunded->value
                || $order['paymentStatus'] === OrderPaymentStatus::PartiallyRefunded->value;
            if ($refunded) {
                $refunds += max(0.0, (float) $order['revenue']);
                $refundedOrders += 1;
            }
            if ($order['status'] === OrderStatus::Cancelled->value) {
                $cancelledOrders += 1;
            }
        }
        $totalOrders = count($rows) + $cancelledOrders;
        $kpis['refunds'] = $refunds;
        $kpis['refundedOrders'] = $refundedOrders;
        $kpis['cancelledOrders'] = $cancelledOrders;
        $kpis['cancellationRate'] = $this->percent($cancelledOrders, $totalOrders);
        $kpis['vatAmount'] = ($finance['taxMode'] ?? 'none') === 'vat' ? $kpis['taxAmount'] : 0.0;
        $kpis['turnoverTax'] = ($finance['taxMode'] ?? 'none') === 'turnover' ? $kpis['taxAmount'] : 0.0;

        return ['rows' => $rows, 'kpis' => $kpis, 'recognized' => $recognized, 'amountsById' => $amountsById, 'fixed' => $fixed];
    }

    /** @return array<string,mixed> */
    private function emptyKpis(int $days, float $fixed): array
    {
        return [
            'grossRevenue' => 0.0, 'netRevenue' => 0.0, 'taxAmount' => 0.0, 'vatAmount' => 0.0,
            'turnoverTax' => 0.0, 'cogs' => 0.0, 'grossMargin' => 0.0, 'grossMarginPercent' => 0.0,
            'shippingRevenue' => 0.0, 'shippingCost' => 0.0, 'paymentFees' => 0.0, 'packagingCost' => 0.0,
            'adCost' => 0.0, 'returnsProvision' => 0.0, 'contribution' => 0.0, 'contributionMarginPercent' => 0.0,
            'fixedCosts' => $fixed, 'netProfit' => 0.0, 'netMarginPercent' => 0.0, 'orders' => 0,
            'aov' => 0.0, 'costPerOrder' => 0.0, 'refunds' => 0.0, 'refundedOrders' => 0,
            'cancelledOrders' => 0, 'cancellationRate' => 0.0, 'avgContributionPerOrder' => 0.0,
            'breakEvenOrders' => 0, 'avgNetProfitPerOrder' => 0.0, 'runRateRevenue' => 0.0,
            'runRateNetProfit' => 0.0, 'periodDays' => $days, 'fixedCostsMonthly' => $fixed, 'units' => 0.0,
        ];
    }

    private function fixedCostsMonthly(array $finance): float
    {
        $sum = 0.0;
        foreach ((array) ($finance['fixedMonthlyCosts'] ?? []) as $row) {
            $sum += max(0.0, (float) ($row['amount'] ?? 0));
        }

        return round($sum);
    }

    private function profitStatus(float $netProfit, float $netMarginPercent, array $finance): string
    {
        if ($netProfit <= 0) {
            return 'loss';
        }
        if ($netMarginPercent < (float) ($finance['targetMarginPercent'] ?? 0)) {
            return 'low';
        }

        return 'healthy';
    }

    // ── integer allocation (largest-remainder) ──────────────────────────────

    /** @param  list<float>  $weights  @return list<float> */
    private function allocateInteger(float $total, array $weights): array
    {
        $safeTotal = (int) round($total);
        if ($weights === []) {
            return [];
        }
        if ($safeTotal === 0 || count($weights) === 1) {
            $single = array_fill(0, count($weights), 0.0);
            $single[0] = (float) $safeTotal;

            return $single;
        }

        $positive = array_map(static fn ($w): float => (is_numeric($w) && $w > 0) ? (float) $w : 0.0, $weights);
        $sum = array_sum($positive);
        if ($sum <= 0) {
            $base = intdiv($safeTotal, count($weights));
            $result = array_fill(0, count($weights), $base);
            $result[0] += $safeTotal - $base * count($weights);

            return array_map(static fn ($v): float => (float) $v, $result);
        }

        $raw = array_map(static fn (float $w): float => $safeTotal * $w / $sum, $positive);
        $floors = array_map(static fn (float $v): int => (int) floor($v), $raw);
        $remainder = $safeTotal - array_sum($floors);
        $order = [];
        foreach ($raw as $index => $value) {
            $order[] = ['index' => $index, 'fraction' => $value - $floors[$index]];
        }
        usort($order, static fn (array $a, array $b): int => $b['fraction'] <=> $a['fraction'] ?: $a['index'] <=> $b['index']);
        $cursor = 0;
        while ($remainder > 0 && $order !== []) {
            $floors[$order[$cursor % count($order)]['index']] += 1;
            $remainder -= 1;
            $cursor += 1;
        }

        return array_map(static fn ($v): float => (float) $v, $floors);
    }

    private function percent(float $part, float $base): float
    {
        if ($base <= 0) {
            return 0.0;
        }

        return round(($part / $base) * 100 * 10) / 10;
    }

    /** Prices round to the nearest 10 AMD, matching the storefront pricing edge. */
    private function roundToNearest10(float $value): float
    {
        return round($value / 10) * 10;
    }

    private function priceBand(float $price): string
    {
        $value = max(0.0, $price);
        if ($value < 1000) {
            return 'lt1k';
        }
        if ($value < 5000) {
            return '1to5k';
        }
        if ($value < 10000) {
            return '5to10k';
        }
        if ($value < 20000) {
            return '10to20k';
        }
        if ($value < 50000) {
            return '20to50k';
        }

        return 'gt50k';
    }

    // ── dimensions ──────────────────────────────────────────────────────────

    /**
     * @param  list<array<string,mixed>>  $recognized
     * @param  array<string,array<string,mixed>>  $amountsById
     * @return array<string, list<array<string,mixed>>>
     */
    private function buildDimensions(array $recognized, array $finance, array $amountsById): array
    {
        $maps = [];
        foreach (self::BUCKETS as $bucket) {
            $maps[$bucket] = [];
        }

        foreach ($recognized as $order) {
            $amounts = $amountsById[(string) $order['id']] ?? null;
            if ($amounts === null) {
                continue;
            }
            $grossByLine = array_map(static fn (array $i): float => max(0.0, (float) $i['gross']), $order['items']);
            $netRev = $this->allocateInteger($amounts['netRevenue'], $grossByLine);
            $shipping = $this->allocateInteger($amounts['shippingCost'], $grossByLine);
            $fees = $this->allocateInteger($amounts['paymentFee'], $grossByLine);
            $packaging = $this->allocateInteger($amounts['packagingCost'], $grossByLine);
            $ads = $this->allocateInteger($amounts['adCost'], $grossByLine);
            $returns = $this->allocateInteger($amounts['returnsProvision'], $grossByLine);

            foreach ($order['items'] as $index => $item) {
                $cogs = (float) ($item['cost'] ?? 0) * max(0, (int) round((float) $item['qty']));
                $contribution = $netRev[$index] - $cogs - $shipping[$index] - $fees[$index] - $packaging[$index] - $ads[$index] - $returns[$index];
                $line = [
                    'productId' => $item['productId'],
                    'qty' => (float) $item['qty'],
                    'unitPrice' => (float) $item['price'],
                    'gross' => (float) $item['gross'],
                    'netRevenue' => $netRev[$index],
                    'cogs' => $cogs,
                    'shippingCost' => $shipping[$index],
                    'paymentFee' => $fees[$index],
                    'adCost' => $ads[$index],
                    'contribution' => $contribution,
                    'item' => $item,
                    'order' => $order,
                ];
                foreach (self::BUCKETS as $bucket) {
                    $seed = $this->dimensionSeed($bucket, $line);
                    $key = $seed['key'];
                    $current = $maps[$bucket][$key] ?? $seed;
                    $current['orders'][$order['id']] = true;
                    $current['units'] += $line['qty'];
                    $current['revenue'] += $line['gross'];
                    $current['netRevenue'] += $line['netRevenue'];
                    $current['cogs'] += $line['cogs'];
                    $current['shippingCost'] += $line['shippingCost'];
                    $current['paymentFee'] += $line['paymentFee'];
                    $current['adCost'] += $line['adCost'];
                    $current['contribution'] += $line['contribution'];
                    if ($line['shippingCost'] > $line['netRevenue'] - $line['cogs']) {
                        $current['shippingExceedsGross'] = true;
                    }
                    $maps[$bucket][$key] = $current;
                }
            }
        }

        $result = [];
        foreach (self::BUCKETS as $bucket) {
            $list = array_map(fn (array $value): array => $this->toDimensionRow($value, $finance), array_values($maps[$bucket]));
            usort($list, static fn (array $a, array $b): int => $b['contribution'] <=> $a['contribution'] ?: $b['revenue'] <=> $a['revenue']);
            $result[$bucket] = $list;
        }

        return $result;
    }

    /** @param  array<string,mixed>  $line  @return array<string,mixed> */
    private function dimensionSeed(string $bucket, array $line): array
    {
        $item = $line['item'];
        $order = $line['order'];
        $base = ['orders' => [], 'units' => 0.0, 'revenue' => 0.0, 'netRevenue' => 0.0, 'cogs' => 0.0, 'shippingCost' => 0.0, 'paymentFee' => 0.0, 'adCost' => 0.0, 'contribution' => 0.0, 'shippingExceedsGross' => false];

        if ($bucket === 'product') {
            return $base + ['key' => $item['productId'], 'productId' => $item['productId'], 'labelHy' => $item['productName']['hy'], 'labelRu' => $item['productName']['ru']];
        }
        if ($bucket === 'category') {
            $key = $item['categoryId'] ?? 'uncategorized';

            return $base + ['key' => $key, 'labelHy' => $item['categoryName']['hy'], 'labelRu' => $item['categoryName']['ru']];
        }
        if ($bucket === 'brand') {
            $key = $item['brandId'] ?? 'nobrand';

            return $base + ['key' => $key, 'labelHy' => $item['brandName'], 'labelRu' => $item['brandName']];
        }
        if ($bucket === 'priceBand') {
            $band = $this->priceBand((float) $line['unitPrice']);
            $label = self::BAND_LABELS[$band];

            return $base + ['key' => $band, 'labelHy' => $label['hy'], 'labelRu' => $label['ru']];
        }
        if ($bucket === 'shippingMethod') {
            $label = $this->shippingMethodLabel((string) $order['shippingMethod']);

            return $base + ['key' => $order['shippingMethod'], 'labelHy' => $label['hy'], 'labelRu' => $label['ru']];
        }
        if ($bucket === 'region') {
            $label = $this->regionLabel((string) $order['region']);

            return $base + ['key' => $order['region'], 'labelHy' => $label['hy'], 'labelRu' => $label['ru']];
        }
        if ($bucket === 'coupon') {
            $code = (string) ($order['couponCode'] ?? '');

            return $base + ['key' => $code !== '' ? $code : 'none', 'labelHy' => $code !== '' ? $code : '—', 'labelRu' => $code !== '' ? $code : '—'];
        }
        $channel = $order['userId'] !== null ? 'account' : 'guest';
        $label = self::CHANNEL_LABELS[$channel];

        return $base + ['key' => $channel, 'labelHy' => $label['hy'], 'labelRu' => $label['ru']];
    }

    /** @param  array<string,mixed>  $value  @return array<string,mixed> */
    private function toDimensionRow(array $value, array $finance): array
    {
        $grossMargin = $value['netRevenue'] - $value['cogs'];
        $contributionPercent = $this->percent($value['contribution'], $value['netRevenue']);
        $status = $value['contribution'] <= 0
            ? 'loss'
            : ($contributionPercent < (float) ($finance['minProductMarginPercent'] ?? 0) ? 'low' : 'healthy');

        return [
            'key' => $value['key'],
            ...(isset($value['productId']) ? ['productId' => $value['productId']] : []),
            'labelHy' => $value['labelHy'],
            'labelRu' => $value['labelRu'],
            'orders' => count($value['orders']),
            'units' => $value['units'],
            'revenue' => $value['revenue'],
            'netRevenue' => $value['netRevenue'],
            'cogs' => $value['cogs'],
            'shippingCost' => $value['shippingCost'],
            'paymentFee' => $value['paymentFee'],
            'adCost' => $value['adCost'],
            'contribution' => $value['contribution'],
            'grossMarginPercent' => $this->percent($grossMargin, $value['netRevenue']),
            'contributionPercent' => $contributionPercent,
            'status' => $status,
            ...($value['shippingExceedsGross'] ? ['shippingExceedsGross' => true] : []),
        ];
    }

    private function shippingMethodLabel(string $method): array
    {
        $cfg = config("lumex.orders.delivery_methods.{$method}");
        if (is_array($cfg) && isset($cfg['label'])) {
            return ['hy' => (string) ($cfg['label']['hy'] ?? $method), 'ru' => (string) ($cfg['label']['ru'] ?? $method)];
        }

        return ['hy' => $method, 'ru' => $method];
    }

    private function regionLabel(string $region): array
    {
        $doc = $this->settings->document();
        foreach ((array) ($doc['regions'] ?? []) as $entry) {
            if (is_array($entry) && ($entry['id'] ?? null) === $region) {
                return ['hy' => (string) ($entry['name']['hy'] ?? $region), 'ru' => (string) ($entry['name']['ru'] ?? $region)];
            }
        }

        return ['hy' => $region, 'ru' => $region];
    }

    // ── alerts, chart, monthly pnl, vat ─────────────────────────────────────

    /**
     * @param  list<array<string,mixed>>  $rows
     * @param  array<string, list<array<string,mixed>>>  $dimensions
     * @return array<string,mixed>
     */
    private function buildAlerts(array $rows, array $dimensions, array $finance): array
    {
        $lossOrders = array_values(array_filter($rows, static fn (array $r): bool => $r['profitStatus'] === 'loss'));
        usort($lossOrders, static fn (array $a, array $b): int => $a['netProfit'] <=> $b['netProfit']);
        $lossOrders = array_slice(array_map(static fn (array $r): array => [
            'key' => $r['id'], 'labelHy' => $r['id'], 'labelRu' => $r['id'],
            'value' => $r['netProfit'], 'secondary' => $r['revenue'], 'orderId' => $r['id'],
        ], $lossOrders), 0, 20);

        $products = $dimensions['product'];
        $lossProducts = array_slice(array_values(array_filter($products, static fn (array $r): bool => $r['status'] === 'loss')), 0, 20);
        $belowTarget = array_slice(array_values(array_filter(
            $products,
            static fn (array $r): bool => $r['status'] !== 'loss' && $r['contributionPercent'] < (float) ($finance['targetMarginPercent'] ?? 0),
        )), 0, 20);

        return [
            'lossOrders' => $lossOrders,
            'lossProducts' => $lossProducts,
            'belowTargetProducts' => $belowTarget,
            'bestContributionProducts' => array_slice($products, 0, 10),
            'shippingOverGross' => array_slice(array_values(array_filter($products, static fn (array $r): bool => (bool) ($r['shippingExceedsGross'] ?? false))), 0, 20),
        ];
    }

    /**
     * @param  list<array<string,mixed>>  $recognized
     * @param  array<string,array<string,mixed>>  $amountsById
     * @return list<array<string,mixed>>
     */
    private function buildDailyChart(array $recognized, array $amountsById, string $fromKey, string $toKey): array
    {
        $points = [];
        $cursor = Carbon::parse($fromKey);
        $end = Carbon::parse($toKey);
        $guard = 0;
        while ($cursor <= $end && $guard < 4000) {
            $key = $cursor->toDateString();
            $points[$key] = ['date' => $key, 'revenue' => 0.0, 'netRevenue' => 0.0, 'contribution' => 0.0, 'orders' => 0];
            $cursor->addDay();
            $guard += 1;
        }
        foreach ($recognized as $order) {
            $key = (string) $order['dateKey'];
            $amounts = $amountsById[(string) $order['id']] ?? null;
            if (! isset($points[$key]) || $amounts === null) {
                continue;
            }
            $points[$key]['revenue'] += $amounts['revenue'];
            $points[$key]['netRevenue'] += $amounts['netRevenue'];
            $points[$key]['contribution'] += $amounts['contribution'];
            $points[$key]['orders'] += 1;
        }

        return array_values($points);
    }

    /** @return list<array<string,mixed>> */
    private function buildMonthlyPnl(array $finance, Carbon $now): array
    {
        $rows = [];
        for ($offset = 11; $offset >= 0; $offset -= 1) {
            $monthStart = $now->copy()->startOfMonth()->subMonths($offset);
            $fromKey = $monthStart->toDateString();
            $fullTo = $monthStart->copy()->endOfMonth();
            $complete = $fullTo->toDateString() < $now->toDateString();
            $toKey = $complete ? $fullTo->toDateString() : $now->toDateString();
            $days = $this->diffDays($fromKey, $toKey) + 1;
            $daysInMonth = $monthStart->daysInMonth;

            $scope = $this->loadScope($fromKey, $toKey);
            $agg = $this->aggregate($scope, $finance, $days, $daysInMonth);
            $k = $agg['kpis'];
            $rows[] = [
                'month' => $monthStart->format('Y-m'),
                'revenue' => $k['grossRevenue'],
                'netRevenue' => $k['netRevenue'],
                'cogs' => $k['cogs'],
                'grossMargin' => $k['grossMargin'],
                'shippingCost' => $k['shippingCost'],
                'paymentFees' => $k['paymentFees'],
                'packagingCost' => $k['packagingCost'],
                'adCost' => $k['adCost'],
                'returnsProvision' => $k['returnsProvision'],
                'contribution' => $k['contribution'],
                'fixedCosts' => $k['fixedCosts'],
                'netProfit' => $k['netProfit'],
                'orders' => $k['orders'],
            ];
        }

        return $rows;
    }

    /** @return array<string,mixed> */
    private function buildVatSummary(array $kpis, array $finance): array
    {
        $mode = (string) ($finance['taxMode'] ?? 'none');
        $outputVat = $mode === 'vat' ? (float) $kpis['vatAmount'] : 0.0;
        $turnoverTax = $mode === 'turnover' ? (float) $kpis['turnoverTax'] : 0.0;
        $vatRate = (float) ($finance['vatRate'] ?? 0);
        $inputVatEstimate = $mode === 'vat' && $vatRate > 0
            ? round(((float) $kpis['cogs']) * $vatRate / (100 + $vatRate))
            : 0.0;

        return [
            'taxMode' => $mode,
            'vatRate' => $vatRate,
            'turnoverTaxRate' => (float) ($finance['turnoverTaxRate'] ?? 0),
            'outputVat' => $outputVat,
            'inputVatEstimate' => $inputVatEstimate,
            'turnoverTax' => $turnoverTax,
            'netVat' => $outputVat - $inputVatEstimate + $turnoverTax,
        ];
    }

    // ── inventory, suppliers, cash, bundles, free shipping ──────────────────

    /** @return array<string,mixed> */
    private function buildInventory(Carbon $now): array
    {
        $lastSold = [];
        foreach (Order::query()->with('items')->where('status', '!=', OrderStatus::Cancelled->value)->get() as $order) {
            foreach ($order->items as $item) {
                $pid = (string) $item->product_id;
                $at = optional($order->placed_at ?? $order->created_at)?->toIso8601String();
                if ($at !== null && (! isset($lastSold[$pid]) || $at > $lastSold[$pid])) {
                    $lastSold[$pid] = $at;
                }
            }
        }

        $stockByProduct = [];
        foreach (InventoryBalance::query()->where('sellable_type', 'product')->with('warehouse')->get() as $balance) {
            if ($balance->warehouse === null || ! $balance->warehouse->is_active) {
                continue;
            }
            $pid = (string) $balance->sellable_id;
            $stockByProduct[$pid] = ($stockByProduct[$pid] ?? 0.0) + (float) $balance->availableQty();
        }

        $rows = [];
        foreach (Product::query()->with('translations')->get() as $product) {
            $pid = (string) $product->id;
            $stock = max(0.0, $stockByProduct[$pid] ?? 0.0);
            $cost = max(0.0, $this->major((int) ($product->cost_price_minor ?? 0)));
            $price = max(0.0, $this->major((int) ($product->base_price_minor ?? 0)));
            $lastSoldAt = $lastSold[$pid] ?? null;
            $rows[] = [
                'productId' => $pid,
                'name' => [
                    'hy' => (string) ($product->translationValue('name', 'hy') ?? ''),
                    'ru' => (string) ($product->translationValue('name', 'ru') ?? ''),
                ],
                'sku' => (string) $product->sku,
                'stock' => $stock,
                'cost' => $cost,
                'price' => $price,
                'valueAtCost' => $stock * $cost,
                'valueAtRetail' => $stock * $price,
                ...($lastSoldAt !== null ? ['lastSoldAt' => $lastSoldAt] : []),
                'daysSinceLastSale' => $lastSoldAt !== null
                    ? (int) floor(($now->getTimestampMs() - Carbon::parse($lastSoldAt)->getTimestampMs()) / self::DAY_MS)
                    : null,
            ];
        }

        $dead = function (int $days) use ($rows): array {
            $filtered = array_values(array_filter($rows, static fn (array $r): bool => $r['stock'] > 0 && ($r['daysSinceLastSale'] === null || $r['daysSinceLastSale'] > $days)));
            usort($filtered, static fn (array $a, array $b): int => $b['valueAtCost'] <=> $a['valueAtCost']);

            return array_slice($filtered, 0, 50);
        };

        $valueAtCost = array_sum(array_map(static fn (array $r): float => $r['valueAtCost'], $rows));
        $valueAtRetail = array_sum(array_map(static fn (array $r): float => $r['valueAtRetail'], $rows));

        return [
            'units' => array_sum(array_map(static fn (array $r): float => $r['stock'], $rows)),
            'valueAtCost' => $valueAtCost,
            'valueAtRetail' => $valueAtRetail,
            'potentialMargin' => $valueAtRetail - $valueAtCost,
            'deadStock60' => $dead(60),
            'deadStock90' => $dead(90),
        ];
    }

    /** @return list<array<string,mixed>> */
    private function buildSupplierList(int $limit = 100): array
    {
        $doc = $this->settings->document();
        $fallback = (float) ($doc['defaultLowStockThreshold'] ?? 3);

        $stockByProduct = [];
        foreach (InventoryBalance::query()->where('sellable_type', 'product')->with('warehouse')->get() as $balance) {
            if ($balance->warehouse === null || ! $balance->warehouse->is_active) {
                continue;
            }
            $pid = (string) $balance->sellable_id;
            $stockByProduct[$pid] = ($stockByProduct[$pid] ?? 0.0) + (float) $balance->availableQty();
        }

        $rows = [];
        foreach (Product::query()->where('status', 'published')->with('translations')->get() as $product) {
            $pid = (string) $product->id;
            $stock = max(0.0, $stockByProduct[$pid] ?? 0.0);
            $threshold = $fallback;
            $targetStock = max(5, (int) (($threshold + 1) * 2));
            $suggestedQty = max(0, $targetStock - $stock);
            $cost = max(0.0, $this->major((int) ($product->cost_price_minor ?? 0)));
            $rows[] = [
                'productId' => $pid,
                'name' => [
                    'hy' => (string) ($product->translationValue('name', 'hy') ?? ''),
                    'ru' => (string) ($product->translationValue('name', 'ru') ?? ''),
                ],
                'sku' => (string) $product->sku,
                'stock' => $stock,
                'targetStock' => $targetStock,
                'suggestedQty' => $suggestedQty,
                'unitCost' => $cost,
                'estimatedCost' => $suggestedQty * $cost,
            ];
        }

        $rows = array_values(array_filter($rows, static fn (array $r): bool => $r['suggestedQty'] > 0));
        usort($rows, static fn (array $a, array $b): int => $b['estimatedCost'] <=> $a['estimatedCost']);

        return array_slice($rows, 0, $limit);
    }

    /**
     * @param  list<array<string,mixed>>  $recognized
     * @return array<string,mixed>
     */
    private function buildCashView(array $kpis, array $recognized): array
    {
        $moneyIn = array_sum(array_map(
            static fn (array $order): float => $order['paymentStatus'] === OrderPaymentStatus::Paid->value ? max(0.0, (float) $order['revenue']) : 0.0,
            $recognized,
        ));
        $moneyOut = $kpis['cogs'] + $kpis['shippingCost'] + $kpis['paymentFees'] + $kpis['packagingCost'] + $kpis['adCost'] + $kpis['fixedCosts'];

        return ['moneyIn' => $moneyIn, 'moneyOut' => $moneyOut, 'netCash' => $moneyIn - $moneyOut, 'note' => 'estimate'];
    }

    /**
     * @param  list<array<string,mixed>>  $recognized
     * @return list<array<string,mixed>>
     */
    private function buildBundles(array $recognized, int $limit = 8): array
    {
        $cheap = [];
        $pairs = [];
        foreach ($recognized as $order) {
            $productIds = array_map(static fn (array $i): string => $i['productId'], $order['items']);
            foreach ($order['items'] as $item) {
                $price = (float) ($item['productPrice'] ?? PHP_FLOAT_MAX);
                if ($price >= 1000) {
                    continue;
                }
                $pid = $item['productId'];
                $entry = $cheap[$pid] ?? ['units' => 0.0, 'product' => $item];
                $entry['units'] += (float) $item['qty'];
                $cheap[$pid] = $entry;
                $bucket = $pairs[$pid] ?? [];
                foreach ($productIds as $otherId) {
                    if ($otherId === $pid) {
                        continue;
                    }
                    $bucket[$otherId] = ($bucket[$otherId] ?? 0) + 1;
                }
                $pairs[$pid] = $bucket;
            }
        }

        $ordersCount = max(1, count($recognized));
        uasort($cheap, static fn (array $a, array $b): int => $b['units'] <=> $a['units']);

        $out = [];
        foreach (array_slice($cheap, 0, $limit, true) as $pid => $value) {
            if ($value['units'] <= 0) {
                continue;
            }
            $item = $value['product'];
            $price = (float) ($item['productPrice'] ?? 0);
            $pairMap = $pairs[$pid] ?? [];
            $pairedId = null;
            $pairCount = 0;
            foreach ($pairMap as $id => $count) {
                if ($count > $pairCount) {
                    $pairCount = $count;
                    $pairedId = $id;
                }
            }
            $discount = 5;
            $out[] = [
                'productId' => $pid,
                'name' => $item['productName'],
                'price' => $price,
                'units' => $value['units'],
                ...($pairedId !== null ? ['pairedProductId' => $pairedId] : []),
                'pairCount' => $pairCount,
                'suggestedTier' => 2,
                'suggestedDiscountPercent' => $discount,
                'projectedAovLift' => round(($price * $discount / 100) * ($value['units'] / $ordersCount)),
            ];
        }

        return $out;
    }

    /**
     * @param  list<array<string,mixed>>  $scope
     * @return array<string,mixed>
     */
    private function recommendFreeShipping(array $scope, array $kpis, array $finance): array
    {
        $doc = $this->settings->document();
        $currentThreshold = (float) ($doc['freeShippingThreshold'] ?? 50000);
        $recognized = array_values(array_filter($scope, fn (array $order): bool => $this->isRecognized($order)));
        $shippingCost = (float) ($finance['shippingCostToUs']['yerevan_courier'] ?? 1000);

        $curve = [];
        for ($threshold = 10000; $threshold <= 100000; $threshold += 10000) {
            $affected = 0;
            $lostShipping = 0.0;
            foreach ($recognized as $order) {
                $revenue = (float) $order['revenue'];
                if ($revenue >= $currentThreshold && $revenue < $threshold) {
                    $affected += 1;
                    $lostShipping += $shippingCost;
                }
            }
            $share = count($recognized) > 0 ? round(($affected / count($recognized)) * 100 * 10) / 10 : 0.0;
            $curve[] = [
                'threshold' => $threshold,
                'affectedOrders' => $affected,
                'affectedShare' => $share,
                'lostShippingRevenue' => $lostShipping,
                'projectedContribution' => (float) $kpis['contribution'] - $lostShipping,
                'breakEvenExtraOrders' => $shippingCost > 0 ? (int) ceil($lostShipping / $shippingCost) : 0,
                'requiredUpliftPercent' => (float) $kpis['grossRevenue'] > 0 ? round(($lostShipping / (float) $kpis['grossRevenue']) * 100 * 10) / 10 : 0.0,
            ];
        }

        // Recommend the lowest threshold that does not erode contribution below today's.
        $recommended = (int) $currentThreshold;
        foreach ($curve as $point) {
            if ($point['projectedContribution'] >= (float) $kpis['contribution']) {
                $recommended = (int) $point['threshold'];
                break;
            }
        }

        return ['currentThreshold' => $currentThreshold, 'recommendedThreshold' => $recommended, 'curve' => $curve];
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** @return array<string,mixed> */
    private function rangePayload(string $fromKey, string $toKey, int $days, string $prevFromKey, string $prevToKey): array
    {
        return [
            'fromMs' => Carbon::parse($fromKey)->startOfDay()->getTimestampMs(),
            'toMs' => Carbon::parse($toKey)->endOfDay()->getTimestampMs(),
            'days' => $days,
            'prevFromMs' => Carbon::parse($prevFromKey)->startOfDay()->getTimestampMs(),
            'prevToMs' => Carbon::parse($prevToKey)->endOfDay()->getTimestampMs(),
        ];
    }

    private function major(int $minor): float
    {
        return $minor / 100;
    }
}
