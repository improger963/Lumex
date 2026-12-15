<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\PurchaseOrderStatus;
use App\Exceptions\ApiException;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Mark an approved PO as sent to the supplier (V4 §16).
 *
 * Pure document transition — "ordered" records that the PO left the building.
 * It changes no stock: incoming expectations are informational until goods are
 * physically accepted (§06 / §17).
 */
final class MarkPurchaseOrderOrdered
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /** @return array{order: PurchaseOrder} */
    public function handle(User $actor, PurchaseOrder $order, array $input = [], ?int $expectedVersion = null): array
    {
        $result = DB::transaction(function () use ($order, $input, $expectedVersion) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status !== PurchaseOrderStatus::Approved) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            if (isset($input['expectedDate'])) {
                $fresh->expected_date = $input['expectedDate'];
            }

            $fresh->forceFill([
                'status' => PurchaseOrderStatus::Ordered,
                'ordered_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderUpdated,
            'purchase_order.updated',
            'purchase_order',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => PurchaseOrderStatus::Ordered->value],
            changedFields: ['status'],
            auditMeta: ['po_number' => $result->po_number],
        );

        // PO status/expected-date summaries changed (§25).
        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $result->load('items')];
    }
}
