<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Approve a purchase order — the commercial snapshot point (V4 §16).
 *
 * From approval onward lines, prices and totals are frozen; receipts post
 * against this snapshot and never re-read supplier prices (§17). The FX rate
 * is recorded ONLY when an explicit, verified rate is supplied — it is never
 * fetched over the network inside the transaction and never invented.
 * Approval is also the only moment incoming expectations become visible on
 * the balance as INFORMATIONAL data — never part of availability (§06).
 */
final class ApprovePurchaseOrder
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
        private readonly CatalogCache $cache,
    ) {}

    /** @return array{order: PurchaseOrder} */
    public function handle(User $actor, PurchaseOrder $order, array $input = [], ?int $expectedVersion = null): array
    {
        $result = DB::transaction(function () use ($actor, $order, $input, $expectedVersion) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status !== PurchaseOrderStatus::PendingApproval) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            if (isset($input['exchangeRate']) && $input['exchangeRate'] !== '') {
                $rate = (string) $input['exchangeRate'];
                if (! preg_match('/^\d{1,6}(\.\d{1,6})?$/', $rate) || Qty::lte($rate, '0')) {
                    throw new ApiException(422, 'INVALID_EXCHANGE_RATE', __('procurement.errors.INVALID_EXCHANGE_RATE'));
                }
                $fresh->exchange_rate = $rate;
            }

            $fresh->forceFill([
                'status' => PurchaseOrderStatus::Approved,
                'approved_by' => $actor->id,
                'approved_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            $warehouse = Warehouse::query()->findOrFail($fresh->warehouse_id);
            foreach ($fresh->items()->get() as $item) {
                $this->engine->adjustIncoming(
                    ['type' => (string) $item->sellable_type, 'id' => (int) $item->sellable_id],
                    $warehouse,
                    $item->outstandingQty(),
                );
            }

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderApproved,
            'purchase_order.updated',
            'purchase_order',
            (string) $result->id,
            $result->items()->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all(),
            $actor,
            hint: ['status' => PurchaseOrderStatus::Approved->value],
            changedFields: ['status'],
            auditMeta: ['po_number' => $result->po_number],
        );

        // Approval writes informational incoming_qty on balances: refresh the
        // inventory-derived read families plus PO summaries (§25). Availability
        // itself stays balance-exact, so only caches are bumped, never numbers.
        $this->invalidateInventory($this->cache, ['availability', 'lowstock', 'product', 'filters', 'purchase']);

        return ['order' => $result->load('items')];
    }
}
