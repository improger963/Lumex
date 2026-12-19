<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Models\CustomerProfile;
use App\Models\CustomerReceivable;
use App\Models\FinancialMovement;
use App\Models\InventoryBalance;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\SupplierPayable;
use App\Models\User;
use App\Services\Finance\FinanceReportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * V8.3.2 §4 — business reporting over authoritative data only.
 *
 * Every figure aggregates real ledger rows (orders, receivables, payables,
 * treasury movements, inventory balances). Date ranges are inclusive. Nothing
 * here fabricates a number: a metric with no source rows returns empty/zero.
 *
 * Money convention: all *_minor fields are integer AMD minor units.
 */
class AdminReportController extends Controller
{
    /**
     * GET /admin/reports/finance — the full admin profitability report (§4).
     * The authoritative projection of per-order contribution, KPIs, dimensions,
     * monthly P&L, VAT, inventory and cash, derived by FinanceReportService from
     * real orders and the owner's finance settings. Money crosses in major units.
     */
    public function finance(Request $request, FinanceReportService $service): JsonResponse
    {
        $this->authorize('viewAny', Order::class);

        $period = $this->periodParam($request);

        return response()->json($service->report($period));
    }

    /**
     * Read-only what-if markup simulation (§4). Never writes prices; projects the
     * period's contribution/break-even for a scoped markup delta.
     */
    public function financeSimulate(Request $request, FinanceReportService $service): JsonResponse
    {
        $this->authorize('viewAny', Order::class);

        $validated = $request->validate([
            'scope' => ['required', 'in:all,category,band'],
            'categoryId' => ['nullable', 'string'],
            'band' => ['nullable', 'string'],
            'markupDeltaPercent' => ['required', 'numeric'],
        ]);

        return response()->json($service->simulate($this->periodParam($request), $validated));
    }

    /**
     * Normalizes the `period` query into the shape the service consumes:
     * 'today' | int days | {from, to}. Anything unrecognized falls back to 30 days.
     *
     * @return array<string,mixed>|int|string
     */
    private function periodParam(Request $request): array|int|string
    {
        $raw = $request->query('period');

        if ($raw === 'today') {
            return 'today';
        }

        if (is_string($raw) && ctype_digit($raw)) {
            return (int) $raw;
        }

        $from = $request->query('from');
        $to = $request->query('to');
        if (is_string($from) && is_string($to)) {
            return ['from' => $from, 'to' => $to];
        }

        return 30;
    }

    // ── §4.1 daily / monthly sales & revenue ────────────────────────────────

    public function sales(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        [$from, $to] = $this->range($request);
        $monthly = $request->query('granularity') === 'month';

        $expr = $this->bucketExpr('created_at', $monthly);

        $rows = Order::query()
            ->selectRaw("{$expr} as bucket, count(*) as orders, sum(total_minor) as revenue_minor")
            ->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59'])
            ->where('status', '!=', OrderStatus::Cancelled->value)
            ->groupBy('bucket')
            ->orderBy('bucket')
            ->limit(400)
            ->get();

        return response()->json([
            'granularity' => $monthly ? 'month' : 'day',
            'from' => $from,
            'to' => $to,
            'items' => $rows,
        ]);
    }

    // ── §4.2 recognized revenue vs COGS vs profit ───────────────────────────

    public function profit(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        [$from, $to] = $this->range($request);

        // Recognized revenue (merchandise + delivery) and COGS from the receivable
        // ledger, restricted to orders recognised inside the window.
        $finance = CustomerReceivable::query()
            ->whereHas('order', fn ($q) => $q->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59']))
            ->selectRaw('coalesce(sum(merchandise_minor + delivery_minor), 0) as revenue_minor')
            ->selectRaw('coalesce(sum(tax_minor), 0) as tax_minor')
            ->selectRaw('coalesce(sum(cogs_minor), 0) as cogs_minor')
            ->first();

        $expenses = (int) FinancialMovement::query()
            ->where('status', 'recorded')
            ->where('direction', 'expense')
            ->whereBetween('occurred_at', [$from, $to])
            ->sum('amount_minor');

        $income = (int) FinancialMovement::query()
            ->where('status', 'recorded')
            ->where('direction', 'income')
            ->whereBetween('occurred_at', [$from, $to])
            ->sum('amount_minor');

        $revenue = (int) ($finance->revenue_minor ?? 0);
        $cogs = (int) ($finance->cogs_minor ?? 0);
        $gross = $revenue - $cogs;

        return response()->json([
            'from' => $from,
            'to' => $to,
            'revenue_minor' => $revenue,
            'tax_minor' => (int) ($finance->tax_minor ?? 0),
            'cogs_minor' => $cogs,
            'gross_profit_minor' => $gross,
            'recorded_expenses_minor' => $expenses,
            'recorded_other_income_minor' => $income,
            // Net operating profit is only stated where the books support it:
            // recognized revenue/cost + recorded treasury expense/income.
            'net_operating_profit_minor' => $gross - $expenses + $income,
        ]);
    }

    // ── §4.3 treasury cash position & movement flow ─────────────────────────

    public function cashFlow(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialMovement::class);
        [$from, $to] = $this->range($request);

        $byDay = FinancialMovement::query()
            ->selectRaw('occurred_at as day, direction, coalesce(sum(amount_minor), 0) as total_minor')
            ->where('status', 'recorded')
            ->whereBetween('occurred_at', [$from, $to])
            ->groupBy('occurred_at', 'direction')
            ->orderBy('occurred_at')
            ->get()
            ->groupBy('day')
            ->map(fn ($group, $day) => [
                'day' => $day,
                'income_minor' => (int) $group->where('direction', 'income')->sum('total_minor'),
                'expense_minor' => (int) $group->where('direction', 'expense')->sum('total_minor'),
            ])
            ->values();

        return response()->json([
            'from' => $from,
            'to' => $to,
            'income_minor' => (int) $byDay->sum('income_minor'),
            'expense_minor' => (int) $byDay->sum('expense_minor'),
            'net_minor' => (int) $byDay->sum(fn ($r) => $r['income_minor'] - $r['expense_minor']),
            'items' => $byDay,
        ]);
    }

    // ── §4.4 customer debts (receivables) ───────────────────────────────────

    public function customerDebts(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerReceivable::class);
        [$from, $to] = $this->range($request, wide: true);

        $rows = CustomerReceivable::query()
            ->with('customer:id,name,email')
            ->whereHas('order', fn ($q) => $q->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59']))
            ->where('recognized_minor', '>', 0)
            ->get()
            ->map(function (CustomerReceivable $r): array {
                return [
                    'order_id' => $r->order_id,
                    'order_number' => $r->order_number,
                    'customer' => $r->customer ? ['id' => $r->customer->id, 'name' => $r->customer->name] : null,
                    'recognized_minor' => (int) $r->recognized_minor,
                    'collected_minor' => (int) $r->allocated_minor + (int) $r->refunded_minor,
                    'outstanding_minor' => $r->outstandingMinor(),
                    'status' => is_string($r->status) ? $r->status : $r->status->value,
                ];
            })
            ->sortByDesc('outstanding_minor')
            ->values();

        return response()->json([
            'from' => $from,
            'to' => $to,
            'total_outstanding_minor' => (int) $rows->sum('outstanding_minor'),
            'items' => $rows,
        ]);
    }

    // ── §4.5 supplier debts (payables) ──────────────────────────────────────

    public function supplierDebts(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierPayable::class);
        [$from, $to] = $this->range($request, wide: true);

        // Payable recognition date is the ledger row's own created_at (invoices →
        // payable is immediate in V8.2.3); due_date drives ageing separately.
        $rows = SupplierPayable::query()
            ->with('supplier:id,name')
            ->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59'])
            ->get()
            ->map(function (SupplierPayable $p): array {
                return [
                    'supplier' => $p->supplier ? ['id' => $p->supplier->id, 'name' => $p->supplier->name] : null,
                    'obligated_minor' => (int) $p->obligated_minor,
                    'settled_minor' => (int) $p->settled_minor,
                    'outstanding_minor' => max(0, (int) $p->obligated_minor - (int) $p->settled_minor),
                    'due_date' => $p->due_date?->toDateString(),
                    'status' => is_string($p->status) ? $p->status : $p->status->value,
                ];
            })
            ->sortByDesc('outstanding_minor')
            ->values();

        return response()->json([
            'from' => $from,
            'to' => $to,
            'total_outstanding_minor' => (int) $rows->sum('outstanding_minor'),
            'items' => $rows,
        ]);
    }

    // ── §4.6 inventory valuation ────────────────────────────────────────────

    public function inventoryValue(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $rows = InventoryBalance::query()
            ->selectRaw('sellable_type, sellable_id, coalesce(sum(on_hand_qty), 0) as qty')
            ->selectRaw('coalesce(sum(on_hand_qty * coalesce(avg_cost_minor, 0)), 0) as value_minor')
            ->groupBy('sellable_type', 'sellable_id')
            ->orderByDesc('value_minor')
            ->limit(200)
            ->get();

        return response()->json([
            'total_value_minor' => (int) $rows->sum('value_minor'),
            'note' => 'Valued at moving weighted-average cost; SKUs with unverified cost report 0 (never fabricated).',
            'items' => $rows,
        ]);
    }

    // ── §4.7 best sellers ───────────────────────────────────────────────────

    public function bestSellers(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        [$from, $to] = $this->range($request);

        $rows = OrderItem::query()
            ->selectRaw('order_items.product_id, order_items.sku, order_items.name_hy, order_items.name_ru')
            ->selectRaw('sum(order_items.fulfilled_qty) as units_sold')
            ->selectRaw('sum(order_items.line_total_minor) as revenue_minor')
            ->whereBetween('order_items.created_at', [$from.' 00:00:00', $to.' 23:59:59'])
            ->where('order_items.fulfilled_qty', '>', 0)
            ->groupBy('order_items.product_id', 'order_items.sku', 'order_items.name_hy', 'order_items.name_ru')
            ->orderByDesc('units_sold')
            ->limit(50)
            ->get();

        return response()->json(['from' => $from, 'to' => $to, 'items' => $rows]);
    }

    // ── §4.8 product profitability ──────────────────────────────────────────

    public function productProfitability(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        [$from, $to] = $this->range($request);

        // Revenue = line totals, cost = snapshot unit cost × fulfilled qty. Lines
        // without a stored cost are excluded from margin (never invented).
        $rows = OrderItem::query()
            ->selectRaw('order_items.product_id, order_items.sku')
            ->selectRaw('sum(order_items.line_total_minor) as revenue_minor')
            ->selectRaw('sum(case when order_items.cost_minor is not null'
                .' then round(order_items.cost_minor * order_items.fulfilled_qty) else 0 end) as cost_minor')
            ->selectRaw('sum(case when order_items.cost_minor is not null then 1 else 0 end) as costed_lines')
            ->whereBetween('order_items.created_at', [$from.' 00:00:00', $to.' 23:59:59'])
            ->where('order_items.fulfilled_qty', '>', 0)
            ->groupBy('order_items.product_id', 'order_items.sku')
            ->orderByDesc('revenue_minor')
            ->limit(200)
            ->get()
            ->map(function ($r): array {
                $revenue = (int) $r->revenue_minor;
                $cost = (int) $r->cost_minor;

                return [
                    'product_id' => $r->product_id,
                    'sku' => $r->sku,
                    'revenue_minor' => $revenue,
                    'cost_minor' => $cost,
                    'margin_minor' => $revenue - $cost,
                    'costed' => (int) $r->costed_lines > 0,
                ];
            });

        return response()->json(['from' => $from, 'to' => $to, 'items' => $rows]);
    }

    // ── §4.9 customer statistics ────────────────────────────────────────────

    public function customerStats(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        [$from, $to] = $this->range($request);

        $rows = Order::query()
            ->selectRaw('user_id, count(*) as orders')
            ->selectRaw('sum(total_minor) as revenue_minor')
            ->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59'])
            ->whereNotNull('user_id')
            ->where('status', '!=', OrderStatus::Cancelled->value)
            ->groupBy('user_id')
            ->orderByDesc('revenue_minor')
            ->limit(100)
            ->get();

        return response()->json([
            'from' => $from,
            'to' => $to,
            'items' => $rows,
            'customers' => [
                'total' => User::query()->whereHas('orders')->count(),
                'with_segment' => CustomerProfile::query()->whereNotNull('segment')->count(),
            ],
        ]);
    }

    /**
     * Inclusive [from, to] ISO dates; default = current month. Reports are cheap
     * aggregations, so an unbounded scan is never allowed.
     *
     * @return array{0:string, 1:string}
     */
    private function range(Request $request, bool $wide = false): array
    {
        $to = (string) ($request->query('to') ?: now()->toDateString());
        $from = (string) ($request->query('from') ?: ($wide
            ? now()->startOfMonth()->toDateString()
            : now()->startOfMonth()->toDateString()));

        return [$from, $to];
    }

    /**
     * Date bucket that works on both engines.
     *
     * `strftime()` is SQLite-only: with DB_CONNECTION=mysql the monthly sales series
     * raised on every call, and the suite never noticed because it runs on SQLite.
     */
    private function bucketExpr(string $column, bool $monthly): string
    {
        if (! $monthly) {
            return "DATE({$column})";
        }

        return match (DB::connection()->getDriverName()) {
            'sqlite' => "strftime('%Y-%m', {$column})",
            default => "DATE_FORMAT({$column}, '%Y-%m')",
        };
    }
}
