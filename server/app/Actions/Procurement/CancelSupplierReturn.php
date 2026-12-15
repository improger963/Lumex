<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\SupplierReturnStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryMovement;
use App\Models\SupplierReturn;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use Illuminate\Http\Request;

/**
 * Cancel a supplier return (V4 §18).
 *
 * The issued movements are compensated — never deleted — via the engine's
 * reversal, so the goods physically come back onto the shelf under the same
 * append-only discipline as every other correction (§08).
 */
final class CancelSupplierReturn
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /** @return array{supplierReturn: SupplierReturn} */
    public function handle(User $actor, SupplierReturn $return, ?string $reason = null): array
    {
        $result = $this->engine->run(function () use ($actor, $return, $reason) {
            /** @var SupplierReturn $fresh */
            $fresh = SupplierReturn::query()->whereKey($return->id)->lockForUpdate()->firstOrFail();

            if ($fresh->status !== SupplierReturnStatus::Issued) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $productIds = [];
            foreach ($fresh->items()->get() as $line) {
                $original = InventoryMovement::query()
                    ->where('idempotency_key', "supplier_return:{$fresh->id}:line:{$line->id}")
                    ->first();

                if ($original === null) {
                    // Movement already compensated by a previous (crashed) run.
                    continue;
                }

                $sellable = $this->sellables->resolve((string) $line->sellable_type, (int) $line->sellable_id);
                $this->engine->reverse(
                    $sellable,
                    $original,
                    $actor,
                    $reason ?? __('procurement.returns.cancelled'),
                    "supplier_return:{$fresh->id}:cancel:{$line->id}",
                );
                $productIds[] = (string) $sellable['product']->id;
            }

            $fresh->forceFill(['status' => SupplierReturnStatus::Cancelled])->save();

            return ['supplierReturn' => $fresh, 'productIds' => array_values(array_unique($productIds))];
        });

        $this->emit(
            $this->request,
            AuditEvent::SupplierReturnCancelled,
            'supplier_return.updated',
            'supplier_return',
            (string) $result['supplierReturn']->id,
            $result['productIds'],
            $actor,
            hint: ['status' => SupplierReturnStatus::Cancelled->value],
            changedFields: ['status', 'onHand'],
            auditMeta: ['return_number' => $result['supplierReturn']->return_number, 'reason' => $reason],
        );

        $this->publishInventory($result['productIds'], $actor, hint: ['action' => 'return.cancel', 'supplier_return_id' => (string) $result['supplierReturn']->id]);
        $this->publishAvailability($this->request, $result['productIds'], $actor, 'unknown');
        $this->invalidateInventory($this->cache, ['availability', 'lowstock', 'purchase']);

        return ['supplierReturn' => $result['supplierReturn']->load('items')];
    }
}
