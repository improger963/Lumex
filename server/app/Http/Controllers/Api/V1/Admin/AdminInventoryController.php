<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\AdjustStock;
use App\Enums\TransferStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdjustStockRequest;
use App\Http\Resources\InventoryBalanceResource;
use App\Http\Resources\InventoryMovementResource;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ReplenishmentRowResource;
use App\Models\InventoryBalance;
use App\Models\InventoryTransfer;
use App\Models\InventoryTransferItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\SellableItems;
use App\Services\Procurement\ReplenishmentService;
use App\Support\CatalogCache;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Administrative inventory surface (V4 §22). Balances are read straight from the
 * authoritative rows (available derived in the resource); adjustments go through
 * AdjustStock which owns the ledger, cost gating, and idempotent replay. The
 * planning endpoint projects ReplenishmentService's verified-data suggestions —
 * never forecasts, never automatic POs (§20).
 */
final class AdminInventoryController extends Controller
{
    public function __construct(
        private readonly AdjustStock $adjust,
        private readonly SellableItems $sellables,
        private readonly ReplenishmentService $replenishment,
        private readonly CatalogCache $cache,
    ) {}

    /** GET /admin/inventory — balance grid with filters, sorting, pagination. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $query = InventoryBalance::query()
            ->with(['warehouse:id,name,is_active', 'product:id,sku,unit', 'product.translations', 'variant:id,product_id,sku']);

        $this->applyBalanceFilters($query, $request);

        match ((string) $request->input('sort', 'updated')) {
            'sku' => $query->orderBy('sellable_type')->orderBy('sellable_id'),
            'on_hand' => $query->orderByDesc('on_hand_qty')->orderBy('id'),
            'lowest' => $query->orderBy('on_hand_qty')->orderBy('id'),
            default => $query->orderByDesc('updated_at')->orderByDesc('id'),
        };

        return $this->paginateBalances($query, $request);
    }

    /**
     * GET /admin/inventory/low-stock — rows at or below their threshold plus
     * full stock-outs, the two lists the replenishment dock consumes (§20).
     */
    public function lowStock(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $query = InventoryBalance::query()
            ->with(['warehouse:id,name,is_active', 'product:id,sku,unit', 'product.translations', 'variant:id,product_id,sku'])
            ->whereRaw('(on_hand_qty - reserved_qty) <= COALESCE(reorder_qty, min_stock_qty)')
            ->where(fn ($w) => $w->whereNotNull('reorder_qty')->orWhereNotNull('min_stock_qty'));

        $this->applyBalanceFilters($query, $request, skipStatus: true);
        $query->orderByRaw('(on_hand_qty - reserved_qty) ASC')->orderBy('id');

        return $this->paginateBalances($query, $request);
    }

    /**
     * GET /admin/inventory/planning — replenishment suggestions (§20 / §23).
     * Query: lookbackDays (1-365), coverDays (0-365), safetyUnits (>=0).
     */
    public function planning(Request $request): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $params = $request->validate([
            'lookbackDays' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'coverDays' => ['sometimes', 'integer', 'min:0', 'max:365'],
            'safetyUnits' => ['sometimes', 'integer', 'min:0', 'max:1000000'],
        ]);
        $outOfStockOnly = filter_var($request->input('outOfStockOnly', false), FILTER_VALIDATE_BOOLEAN);

        // Full-scan read model: bounded lowstock-family cache (§25) — every
        // balance-mutating action bumps that family, and the rows carry no
        // costs, so nothing confidential is ever cached. Locale is keyed in
        // because names are localized.
        $key = 'planning:'.md5(json_encode([$params, $outOfStockOnly], JSON_UNESCAPED_UNICODE) ?: '')
            .':'.app()->getLocale();

        $payload = $this->cache->remember('lowstock', $key, (int) config('lumex.inventory.cache.lowstock_ttl', 120), function () use ($params, $outOfStockOnly, $request): array {
            $rows = $this->replenishment->plan($params);

            if ($outOfStockOnly) {
                $rows = array_values(array_filter($rows, fn (array $r): bool => $r['out_of_stock'] || $r['suggested'] > 0));
            }

            return [
                'items' => array_map(fn (array $r): array => ReplenishmentRowResource::make($r)->resolve($request), $rows),
                'assumptions' => $rows[0]['assumptions'] ?? [
                    'lookbackDays' => 30, 'coverDays' => 14, 'safetyUnits' => 0,
                ],
            ];
        });

        return response()->json($payload);
    }

    /**
     * GET /admin/inventory/{identifier} — one sellable's picture across the
     * network: per-warehouse balances plus in-transit. Identifier accepts
     * variant:{id}, product:{id}, or a bare SKU (§04 identity rules).
     */
    public function show(Request $request, string $identifier): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $sellable = $this->resolveIdentifier($identifier);

        $balances = InventoryBalance::query()
            ->with(['warehouse:id,name,is_active', 'product:id,sku,unit', 'product.translations', 'variant:id,product_id,sku'])
            ->forSellable($sellable['type'], $sellable['id'])
            ->orderBy('warehouse_id')
            ->get();

        // §12: in-transit is derived (dispatched − received), never a balance.
        $inTransit = (float) InventoryTransferItem::query()
            ->whereIn('sellable_type', [$sellable['type']])
            ->where('sellable_id', $sellable['id'])
            ->whereIn('transfer_id', InventoryTransfer::query()
                ->whereIn('status', [TransferStatus::Dispatched, TransferStatus::PartiallyReceived])
                ->select('id'))
            ->selectRaw('COALESCE(SUM(dispatched_qty - received_qty), 0) AS agg')
            ->value('agg');

        // §21 — the storefront's sellable number counts ACTIVE warehouses only
        // (AvailabilityService). The console must answer the same question the
        // same way, so `available` is the sellable total; the on-hand sitting in
        // deactivated warehouses is reported separately as `strandedOnHand`
        // instead of being silently presented as sellable stock.
        $active = $balances->filter(fn (InventoryBalance $b): bool => (bool) ($b->warehouse?->is_active ?? true));
        $stranded = $balances->reject(fn (InventoryBalance $b): bool => (bool) ($b->warehouse?->is_active ?? true));

        return response()->json([
            'sellableType' => $sellable['type'],
            'sellableId' => (string) $sellable['id'],
            'sku' => $sellable['variant']['sku'] ?? $sellable['product']->sku,
            'name' => $sellable['product']->localized('name'),
            'unit' => $sellable['unit'],
            'totals' => [
                'onHand' => (float) $balances->sum(fn (InventoryBalance $b) => (float) $b->on_hand_qty),
                'reserved' => (float) $balances->sum(fn (InventoryBalance $b) => (float) $b->reserved_qty),
                'available' => (float) $active->sum(fn (InventoryBalance $b) => $b->availableQty()),
                'incoming' => (float) $balances->sum(fn (InventoryBalance $b) => (float) $b->incoming_qty),
                'strandedOnHand' => (float) $stranded->sum(fn (InventoryBalance $b) => (float) $b->on_hand_qty),
            ],
            'inTransit' => $inTransit,
            'balances' => $balances->map(fn (InventoryBalance $b) => InventoryBalanceResource::make($b)->resolve($request))->all(),
        ]);
    }

    /**
     * POST /admin/inventory/adjustments — authorized manual movement (§11 / §22).
     * Replay of the same idempotencyKey answers 200, first write answers 201.
     */
    public function adjust(AdjustStockRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $data = $request->validated();
        $warehouse = Warehouse::query()->findOrFail((int) $data['warehouseId']);
        $this->authorize('adjust', InventoryBalance::class);

        $result = $this->adjust->handle(
            $actor,
            $warehouse,
            (string) $data['sellableType'],
            (int) $data['sellableId'],
            $data,
        );

        $payload = [
            'movement' => InventoryMovementResource::make($result['adjustment']['movement'])->resolve($request),
            'replayed' => $result['replayed'],
        ];

        return response()->json($payload, $result['replayed'] ? 200 : 201);
    }

    // ---------------------------------------------------------------- helpers

    /** Shared list filters: warehouse, sellable kind, stock status, free text. */
    private function applyBalanceFilters(Builder $query, Request $request, bool $skipStatus = false): void
    {
        if (($warehouseId = $request->input('warehouseId')) !== null && $warehouseId !== '') {
            $query->where('warehouse_id', (int) $warehouseId);
        }
        if (in_array((string) $request->input('sellableType'), ['product', 'variant'], true)) {
            $query->where('sellable_type', (string) $request->input('sellableType'));
        }
        if (! $skipStatus) {
            match ((string) $request->input('status', '')) {
                'low' => $query->whereRaw('(on_hand_qty - reserved_qty) <= COALESCE(reorder_qty, min_stock_qty)')
                    ->where(fn ($w) => $w->whereNotNull('reorder_qty')->orWhereNotNull('min_stock_qty'))
                    ->whereRaw('(on_hand_qty - reserved_qty) > 0'),
                'out' => $query->whereRaw('(on_hand_qty - reserved_qty) <= 0'),
                'positive' => $query->whereRaw('(on_hand_qty - reserved_qty) > 0'),
                default => null,
            };
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $productIds = Product::query()->where('sku', 'like', $like)->pluck('id');
            $variantIds = ProductVariant::query()->where('sku', 'like', $like)->pluck('id');
            $query->where(function (mixed $w) use ($productIds, $variantIds): void {
                $w->whereIn('product_id', $productIds)->orWhereIn('variant_id', $variantIds);
            });
        }
    }

    private function paginateBalances(Builder $query, Request $request): JsonResponse
    {
        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (InventoryBalance $b) => InventoryBalanceResource::make($b)->resolve($request),
        ));
    }

    /** @return array{type: string, id: int, product: Product, variant: ?ProductVariant, unit: string, warehouse_unit: string} */
    private function resolveIdentifier(string $identifier): array
    {
        if (str_starts_with($identifier, 'variant:')) {
            return $this->sellables->resolve('variant', (int) substr($identifier, 8));
        }
        if (str_starts_with($identifier, 'product:')) {
            return $this->sellables->resolve('product', (int) substr($identifier, 8));
        }

        return $this->sellables->resolveBySku($identifier);
    }
}
