<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\AdjustStock;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdjustStockRequest;
use App\Http\Resources\InventoryMovementResource;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Administrative stock surface (Phase 02 simplification). Balances are read
 * straight from the single logical stock warehouse; adjustments go through
 * AdjustStock which owns the ledger, cost gating and idempotent replay. The
 * balance-grid console, low-stock list, planning and transfer/count endpoints
 * were retired together with warehouse management.
 */
final class AdminInventoryController extends Controller
{
    public function __construct(
        private readonly AdjustStock $adjust,
        private readonly SellableItems $sellables,
        private readonly InventoryEngine $engine,
    ) {}

    /**
     * GET /admin/inventory/{identifier} — one sellable's stock picture on the
     * single logical balance. Identifier accepts variant:{id}, product:{id},
     * or a bare SKU.
     */
    public function show(Request $request, string $identifier): JsonResponse
    {
        $this->authorize('viewAny', InventoryBalance::class);

        $sellable = $this->resolveIdentifier($identifier);

        $balance = InventoryBalance::query()
            ->where('warehouse_id', $this->engine->logicalWarehouse()->id)
            ->forSellable($sellable['type'], $sellable['id'])
            ->first();

        return response()->json([
            'sellableType' => $sellable['type'],
            'sellableId' => (string) $sellable['id'],
            'sku' => $sellable['variant']['sku'] ?? $sellable['product']->sku,
            'name' => $sellable['product']->localized('name'),
            'unit' => $sellable['unit'],
            'version' => $balance?->version,
            'totals' => [
                'onHand' => $balance !== null ? (float) $balance->on_hand_qty : 0.0,
                'reserved' => $balance !== null ? (float) $balance->reserved_qty : 0.0,
                'available' => $balance !== null ? max(0.0, (float) $balance->availableQty()) : 0.0,
            ],
        ]);
    }

    /**
     * POST /admin/inventory/adjustments — authorized manual movement.
     * Replay of the same idempotencyKey answers 200, first write answers 201.
     */
    public function adjust(AdjustStockRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $data = $request->validated();
        $this->authorize('adjust', InventoryBalance::class);

        $result = $this->adjust->handle(
            $actor,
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
