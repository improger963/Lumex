<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentTransaction;
use App\Models\Refund;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Phase 03 §8 — the single sales report, replacing the retired finance
 * console's eleven report endpoints. Every figure is read from authoritative
 * retail records only: orders, succeeded payment transactions, executed
 * refunds and the frozen per-item acquisition-cost snapshots. No journal, no
 * accounting engine, no simulation.
 *
 * Honesty rules baked into the shape:
 *  - order value, completed sales and collected money are DIFFERENT numbers
 *    and never merged;
 *  - COGS uses the original order_items.cost_minor snapshot, never the current
 *    product cost;
 *  - a fulfilled line without a cost snapshot makes its ORDER's profit unknown
 *    — unknown is never priced at zero, so profit is computed only over
 *    fully-costed orders and the uncosted share is reported separately;
 *  - "gross product profit" is merchandise margin only — no expenses or taxes
 *    are netted, and the payload says so.
 */
final class AdminSalesReportController extends Controller
{
    /** Preset windows offered by the Sales Reports page. */
    private const RANGES = ['today', 'week', 'month', 'custom'];

    public function __invoke(Request $request): JsonResponse
    {
        [$from, $to, $range] = $this->window($request);

        $orders = $this->orders($from, $to);
        $money = $this->money($orders, $from, $to);
        $cost = $this->costOfSoldProducts($orders);
        $bestSellers = $this->bestSellers($orders);
        $daily = $request->query('granularity') === 'day' ? $this->daily($orders, $from, $to) : null;

        // Completed sales: delivered/completed orders placed in the window —
        // the revenue basis the margin is computed on.
        $completedOrders = $orders->whereIn('status', [OrderStatus::Delivered, OrderStatus::Completed]);
        $completedSalesMinor = (int) $completedOrders->sum(fn (Order $o): int => (int) $o->total_minor);
        $cancelledMinor = (int) $orders
            ->where('status', OrderStatus::Cancelled)
            ->sum(fn (Order $o): int => (int) $o->total_minor);

        $basis = $completedSalesMinor - $cost['unknownCostSalesMinor'];
        $grossProductProfitMinor = $basis - $cost['cogsMinor'];

        // Phase 04 §1 — acquisition costs, gross profit and margins are
        // confidential: they ride the admin-only `reports.profit` capability,
        // never the `orders` grant that opens this report. Unauthorized
        // readers receive the payload WITHOUT the cost/margin blocks at all —
        // redaction happens in the response, not in the client.
        $profitVisible = (bool) $request->user()?->canPermission('reports.profit');

        return response()->json([
            'range' => $range,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'currency' => (string) config('lumex.currency', 'AMD'),
            'profitVisible' => $profitVisible,
            'orders' => [
                'count' => $orders->count(),
                'valueMinor' => (int) $orders->sum(fn (Order $o): int => (int) $o->total_minor),
                'completedCount' => $completedOrders->count(),
                'completedSalesMinor' => $completedSalesMinor,
                'cancelledCount' => $orders->where('status', OrderStatus::Cancelled)->count(),
                'cancelledValueMinor' => $cancelledMinor,
            ],
            'collected' => [
                'paymentsReceivedMinor' => $money['paymentsMinor'],
                'paymentsCount' => $money['paymentsCount'],
                'refundsMinor' => $money['refundsMinor'],
                'refundsCount' => $money['refundsCount'],
                'netCollectedMinor' => $money['paymentsMinor'] - $money['refundsMinor'],
            ],
            // Confidential blocks — structurally absent for staff without the
            // `reports.profit` grant, so no projection can invent them.
            ...($profitVisible ? [
                'cost' => [
                    'cogsMinor' => $cost['cogsMinor'],
                    'unknownCostLineCount' => $cost['unknownLines'],
                    // Completed-sales value of orders that contain at least one
                    // uncosted fulfilled line — their profit is UNKNOWN, not zero.
                    'unknownCostSalesMinor' => $cost['unknownCostSalesMinor'],
                ],
                'margin' => [
                    'basis' => 'completed-sales-with-known-cost',
                    // Gross PRODUCT profit only: no expenses, rent, salaries or
                    // taxes are known to this report — never present it as net.
                    'grossProductProfitMinor' => $grossProductProfitMinor,
                    'grossMarginPercent' => $basis > 0
                        ? round($grossProductProfitMinor / $basis * 100, 1)
                        : null,
                    'isNetBusinessProfit' => false,
                ],
            ] : []),
            'bestSellers' => $bestSellers,
            // Opt-in daily breakdown (granularity=day) over the SAME order
            // population; quiet days are filled so the series is continuous.
            'daily' => $daily,
            'generatedAt' => Carbon::now(config('lumex.business_timezone', 'Asia/Yerevan'))->toIso8601String(),
        ]);
    }

    /**
     * @return array{0: Carbon, 1: Carbon, 2: string}
     */
    private function window(Request $request): array
    {
        $timezone = (string) config('lumex.business_timezone', 'Asia/Yerevan');
        $range = (string) $request->query('range', 'month');
        if (! in_array($range, self::RANGES, true)) {
            $range = 'month';
        }

        $now = Carbon::now($timezone);

        [$from, $to] = match ($range) {
            'today' => [$now->copy()->startOfDay(), $now->copy()->endOfDay()],
            'week' => [$now->copy()->startOfWeek(), $now->copy()->endOfWeek()],
            'month' => [$now->copy()->startOfMonth(), $now->copy()->endOfMonth()],
            default => $this->customWindow($request, $timezone, $now),
        };

        return [$from, $to, $range];
    }

    /**
     * @return array{0: Carbon, 1: Carbon}
     */
    private function customWindow(Request $request, string $timezone, Carbon $now): array
    {
        $from = $request->query('from') !== null
            ? Carbon::parse((string) $request->query('from'), $timezone)->startOfDay()
            : $now->copy()->startOfMonth();
        $to = $request->query('to') !== null
            ? Carbon::parse((string) $request->query('to'), $timezone)->endOfDay()
            : $now->copy()->endOfDay();

        if ($from->greaterThan($to)) {
            [$from, $to] = [$to->copy()->startOfDay(), $from->copy()->endOfDay()];
        }

        return [$from, $to];
    }

    /**
     * Orders PLACED in the window — one query, narrow columns, reused by the
     * money/cost/best-seller passes so every figure shares one population.
     *
     * @return Collection<int, Order>
     */
    private function orders(Carbon $from, Carbon $to)
    {
        return Order::query()
            ->whereBetween('placed_at', [$from, $to])
            ->get(['id', 'placed_at', 'total_minor', 'status']);
    }

    /**
     * Collected money in the window: SUCCEEDED capture/cash/bank transactions
     * and EXECUTED refunds. An explicit transaction list is used when orders
     * exist so the window stays order-population consistent for refunds;
     * payments are keyed on their own created_at (what actually landed).
     *
     * @param  Collection<int, Order>  $orders
     * @return array<string, int>
     */
    private function money($orders, Carbon $from, Carbon $to): array
    {
        $payments = PaymentTransaction::query()
            ->whereBetween('created_at', [$from, $to])
            ->where('status', 'succeeded')
            ->whereIn('type', ['capture', 'cash_collection', 'bank_transfer_confirmation'])
            ->get(['amount_minor']);

        $refunds = Refund::query()
            ->whereBetween('executed_at', [$from, $to])
            ->where('status', 'succeeded')
            ->get(['amount_minor']);

        return [
            'paymentsMinor' => (int) $payments->sum(fn (PaymentTransaction $tx): int => (int) $tx->amount_minor),
            'paymentsCount' => $payments->count(),
            'refundsMinor' => (int) $refunds->sum(fn (Refund $refund): int => (int) $refund->amount_minor),
            'refundsCount' => $refunds->count(),
        ];
    }

    /**
     * COGS from the frozen acquisition-cost snapshots on fulfilled lines.
     * A line with a NULL or non-positive cost snapshot counts as UNKNOWN and
     * makes its whole order's profit unknown — nothing is fabricated.
     *
     * @param  Collection<int, Order>  $orders
     * @return array{cogsMinor: int, unknownLines: int, unknownCostSalesMinor: int}
     */
    private function costOfSoldProducts($orders): array
    {
        if ($orders->isEmpty()) {
            return ['cogsMinor' => 0, 'unknownLines' => 0, 'unknownCostSalesMinor' => 0];
        }

        $lines = OrderItem::query()
            ->whereIn('order_id', $orders->pluck('id'))
            ->where('fulfilled_qty', '>', 0)
            ->get(['order_id', 'fulfilled_qty', 'cost_minor']);

        $cogs = 0;
        $unknownLines = 0;
        $unknownOrderIds = [];

        foreach ($lines as $line) {
            $cost = $line->cost_minor !== null ? (int) $line->cost_minor : null;

            if ($cost === null || $cost <= 0) {
                $unknownLines++;
                $unknownOrderIds[(int) $line->order_id] = true;

                continue;
            }

            $cogs += (int) round((float) $line->fulfilled_qty * $cost);
        }

        $unknownSales = $unknownOrderIds === [] ? 0 : (int) $orders
            ->whereIn('status', [OrderStatus::Delivered, OrderStatus::Completed])
            ->filter(static fn (Order $o): bool => isset($unknownOrderIds[(int) $o->id]))
            ->sum(fn (Order $o): int => (int) $o->total_minor);

        return [
            'cogsMinor' => $cogs,
            'unknownLines' => $unknownLines,
            'unknownCostSalesMinor' => $unknownSales,
        ];
    }

    /**
     * Per-day order counts and completed sales over the same window population,
     * bucketed on placed_at in the business timezone. The series stops at today
     * so a still-open month never renders a run of empty future buckets.
     *
     * @param  Collection<int, Order>  $orders
     * @return list<array{date: string, orders: int, completedSalesMinor: int}>
     */
    private function daily($orders, Carbon $from, Carbon $to): array
    {
        $timezone = (string) config('lumex.business_timezone', 'Asia/Yerevan');
        $completed = [OrderStatus::Delivered, OrderStatus::Completed];
        $byDay = [];

        foreach ($orders as $order) {
            $placed = $order->placed_at !== null
                ? Carbon::parse((string) $order->placed_at)->timezone($timezone)->toDateString()
                : null;

            if ($placed === null) {
                continue;
            }

            $byDay[$placed]['orders'] = ($byDay[$placed]['orders'] ?? 0) + 1;

            if (in_array($order->status, $completed, true)) {
                $byDay[$placed]['completedSalesMinor'] = ($byDay[$placed]['completedSalesMinor'] ?? 0) + (int) $order->total_minor;
            }
        }

        $series = [];
        $cursor = $from->copy()->startOfDay();
        $last = $to->greaterThan(Carbon::now($timezone)) ? Carbon::now($timezone) : $to;

        while ($cursor->lessThanOrEqualTo($last)) {
            $day = $cursor->toDateString();
            $series[] = [
                'date' => $day,
                'orders' => $byDay[$day]['orders'] ?? 0,
                'completedSalesMinor' => $byDay[$day]['completedSalesMinor'] ?? 0,
            ];
            $cursor->addDay();
        }

        return $series;
    }

    /**
     * Best sellers by fulfilled units inside the window's order population,
     * aggregated on the immutable order-item snapshot (never current catalog).
     *
     * @param  Collection<int, Order>  $orders
     * @return list<array<string, mixed>>
     */
    private function bestSellers($orders, int $limit = 10): array
    {
        if ($orders->isEmpty()) {
            return [];
        }

        $completedIds = $orders
            ->whereIn('status', [OrderStatus::Delivered, OrderStatus::Completed])
            ->pluck('id');

        if ($completedIds->isEmpty()) {
            return [];
        }

        return OrderItem::query()
            ->selectRaw('sku, MAX(name_ru) as name, SUM(fulfilled_qty) as units, SUM(line_total_minor) as revenue_minor')
            ->whereIn('order_id', $completedIds)
            ->where('fulfilled_qty', '>', 0)
            ->groupBy('sku')
            ->orderByDesc('units')
            ->limit($limit)
            ->get()
            ->map(static fn (object $row): array => [
                'sku' => (string) $row->sku,
                'name' => (string) $row->name,
                'unitsSold' => (float) $row->units,
                'revenueMinor' => (int) $row->revenue_minor,
            ])
            ->all();
    }
}
