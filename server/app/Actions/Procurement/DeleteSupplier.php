<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Supplier;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Retire a supplier safely (V4 §14).
 *
 * Once purchase history exists, deletion is refused and deactivation is the
 * documented off-ramp — the same discipline as warehouses. A supplier with no
 * orders and no product mappings is soft-deleted so its audit trail and any
 * historical references stay resolvable.
 */
final class DeleteSupplier
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /** @return array{deleted: bool, deactivated: bool} */
    public function handle(User $actor, Supplier $supplier): array
    {
        DB::transaction(function () use ($actor, $supplier): void {
            /** @var Supplier $fresh */
            $fresh = Supplier::query()->whereKey($supplier->id)->lockForUpdate()->firstOrFail();

            if ($fresh->purchaseOrders()->exists()) {
                // Purchase history: never delete, deactivation only (§14).
                throw new ApiException(409, 'SUPPLIER_HAS_HISTORY', __('procurement.errors.SUPPLIER_HAS_HISTORY'));
            }

            if ($fresh->supplierProducts()->exists()) {
                throw new ApiException(409, 'SUPPLIER_HAS_PRODUCTS', __('procurement.errors.SUPPLIER_HAS_PRODUCTS'));
            }

            $fresh->forceFill(['updated_by' => $actor->id])->save();
            $fresh->delete();
        });

        $this->emit(
            $this->request,
            AuditEvent::SupplierUpdated,
            'supplier.updated',
            'supplier',
            (string) $supplier->id,
            [],
            $actor,
            hint: [],
            changedFields: ['supplier'],
            auditMeta: ['deleted' => true],
        );

        $this->invalidateInventory($this->cache, ['supplier']);

        return ['deleted' => true, 'deactivated' => false];
    }
}
