<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\User;
use App\Models\Warehouse;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Safe warehouse retirement (V4 §05).
 *
 * A warehouse that has ever moved stock can never be deleted — history and
 * valuation depend on it. Such rows are deactivated instead (is_active=false
 * blocks new receipts, transfers and reservations while leaving reports
 * intact). Only pristine warehouses are removable.
 */
final class DeleteWarehouse
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /** @return array{deleted: bool, deactivated: bool} */
    public function handle(User $actor, Warehouse $warehouse): array
    {
        if ($warehouse->is_default) {
            throw new ApiException(409, 'DEFAULT_WAREHOUSE', __('inventory.errors.DEFAULT_WAREHOUSE_DELETE'));
        }

        if ($warehouse->hasInventoryHistory()) {
            DB::transaction(function () use ($actor, $warehouse): void {
                $warehouse->forceFill(['is_active' => false, 'updated_by' => $actor->id])->save();
                $this->bumpVersion($warehouse);
                $this->emit(
                    $this->request,
                    AuditEvent::WarehouseUpdated,
                    'warehouse.changed',
                    'warehouse',
                    (string) $warehouse->id,
                    [(string) $warehouse->id],
                    $actor,
                    hint: ['code' => $warehouse->code, 'deactivated' => true],
                    changedFields: ['isActive'],
                    version: (int) $warehouse->version,
                );
            });

            $this->invalidateInventory($this->cache, ['warehouse']);

            return ['deleted' => false, 'deactivated' => true];
        }

        DB::transaction(function () use ($actor, $warehouse): void {
            $warehouse->delete();
            $this->emit(
                $this->request,
                AuditEvent::WarehouseUpdated,
                'warehouse.changed',
                'warehouse',
                (string) $warehouse->id,
                [(string) $warehouse->id],
                $actor,
                hint: ['code' => $warehouse->code, 'deleted' => true],
                changedFields: ['deleted'],
            );
        });

        $this->invalidateInventory($this->cache, ['warehouse']);

        return ['deleted' => true, 'deactivated' => false];
    }
}
