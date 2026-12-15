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
 * Send a draft PO for approval (V4 §16). Explicit transition draft →
 * pending_approval; the document content itself is unchanged here.
 */
final class SubmitPurchaseOrder
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /** @return array{order: PurchaseOrder} */
    public function handle(User $actor, PurchaseOrder $order, ?int $expectedVersion = null): array
    {
        $result = DB::transaction(function () use ($order, $expectedVersion) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status !== PurchaseOrderStatus::Draft) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            if (! $fresh->items()->exists()) {
                throw new ApiException(422, 'PO_LINES_REQUIRED', __('procurement.errors.PO_LINES_REQUIRED'));
            }

            $fresh->forceFill(['status' => PurchaseOrderStatus::PendingApproval])->save();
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
            hint: ['status' => PurchaseOrderStatus::PendingApproval->value],
            changedFields: ['status'],
            auditMeta: ['po_number' => $result->po_number],
        );

        // Approval-queue summaries changed (§25).
        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $result->load('items')];
    }
}
