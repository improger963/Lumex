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
 * Warehouse create/update (V4 §05).
 *
 * Code is stable and unique; the default designation is mutually exclusive and
 * re-assigned inside the same transaction. Updates honour expectedVersion like
 * every other mutation surface.
 */
final class UpsertWarehouse
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /** @param  array<string, mixed>  $data */
    public function handle(User $actor, ?Warehouse $warehouse, array $data): Warehouse
    {
        $created = $warehouse === null;

        $result = DB::transaction(function () use ($actor, $warehouse, $data, $created): Warehouse {
            if ($warehouse !== null) {
                $this->guardVersion((int) $warehouse->version, $data['expectedVersion'] ?? null);
            }

            $code = strtoupper(trim((string) ($data['code'] ?? '')));
            if ($code === '') {
                throw new ApiException(422, 'VALIDATION', __('inventory.errors.WAREHOUSE_CODE_REQUIRED'));
            }

            $clash = Warehouse::query()->where('code', $code)
                ->when($warehouse, fn ($q) => $q->whereKeyNot($warehouse->id))
                ->exists();
            if ($clash) {
                throw new ApiException(409, 'CODE_TAKEN', __('inventory.errors.WAREHOUSE_CODE_TAKEN'));
            }

            $isDefault = (bool) ($data['is_default'] ?? $warehouse?->is_default ?? false);

            $warehouse ??= new Warehouse;
            $warehouse->fill([
                'code' => $code,
                'name' => $data['name'] ?? $warehouse->name,
                'address' => $data['address'] ?? $warehouse->address,
                'phone' => $data['phone'] ?? $warehouse->phone,
                'email' => $data['email'] ?? $warehouse->email,
                'notes' => $data['notes'] ?? $warehouse->notes,
                'is_active' => array_key_exists('isActive', $data) ? (bool) $data['isActive'] : ($warehouse->is_active ?? true),
                'is_default' => $isDefault,
            ]);

            if ($created) {
                $warehouse->created_by = $actor->id;
            }
            $warehouse->updated_by = $actor->id;
            $warehouse->save();
            $this->bumpVersion($warehouse);

            if ($isDefault) {
                Warehouse::query()->whereKeyNot($warehouse->id)->update(['is_default' => false]);
            }

            $this->emit(
                $this->request,
                $created ? AuditEvent::WarehouseCreated : AuditEvent::WarehouseUpdated,
                'warehouse.changed',
                'warehouse',
                (string) $warehouse->id,
                [(string) $warehouse->id],
                $actor,
                hint: ['code' => $warehouse->code],
                changedFields: array_keys($data),
                version: (int) $warehouse->version,
            );

            return $warehouse->refresh();
        });

        $this->invalidateInventory($this->cache, ['warehouse']);

        return $result;
    }
}
