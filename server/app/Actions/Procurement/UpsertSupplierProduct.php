<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\User;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Map a sellable item to a supplier (V4 §15).
 *
 * One sellable can carry many supplier mappings; each (supplier, sellable)
 * pair is unique and upserting revises the existing row rather than
 * duplicating it. Supplier SKU, price, MOQ and lead time are recorded only as
 * given — never guessed — and purchase prices stay confidential: they never
 * touch a public response and never alter a selling price (§15). At most one
 * active mapping per sellable keeps is_preferred.
 */
final class UpsertSupplierProduct
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{supplierId?: int, sellableType?: string, sellableId?: int|string, supplierSku?: ?string, supplierModel?: ?string, purchasePrice?: ?string, currency?: ?string, minOrderQty?: ?string, packageQty?: ?string, leadTimeDays?: ?int, isActive?: bool, isPreferred?: bool}  $input
     * @return array{mapping: SupplierProduct, created: bool}
     */
    public function handle(User $actor, array $input, ?SupplierProduct $mapping = null): array
    {
        $result = DB::transaction(function () use ($input, $mapping) {
            $supplier = Supplier::query()->findOrFail((int) ($mapping?->supplier_id ?? $input['supplierId'] ?? 0));

            $sellable = $this->sellables->resolve(
                (string) ($mapping?->sellable_type ?? $input['sellableType'] ?? ''),
                (int) ($mapping?->sellable_id ?? $input['sellableId'] ?? 0),
            );

            $existing = $mapping ?? SupplierProduct::query()
                ->where('supplier_id', $supplier->id)
                ->where('sellable_type', $sellable['type'])
                ->where('sellable_id', $sellable['id'])
                ->first();

            $priceMinor = null;
            if (($raw = $input['purchasePrice'] ?? null) !== null && $raw !== '') {
                $priceMinor = $this->toMinor($raw)
                    ?? throw new ApiException(422, 'INVALID_PRICE', __('procurement.errors.INVALID_PRICE'));
            }

            $moq = isset($input['minOrderQty']) && $input['minOrderQty'] !== ''
                ? Qty::of($input['minOrderQty'])
                : null;
            if ($moq !== null && Qty::isNegative($moq)) {
                throw new ApiException(422, 'NEGATIVE_QUANTITY', __('inventory.errors.NEGATIVE_QUANTITY'));
            }

            $isPreferred = (bool) ($input['isPreferred'] ?? $existing?->is_preferred ?? false);
            $isActive = (bool) ($input['isActive'] ?? $existing?->is_active ?? true);

            // §15 — a single preferred source per sellable, active mappings only.
            if ($isPreferred && $isActive) {
                SupplierProduct::query()
                    ->where('sellable_type', $sellable['type'])
                    ->where('sellable_id', $sellable['id'])
                    ->where('is_active', true)
                    ->where('supplier_id', '!=', $supplier->id)
                    ->update(['is_preferred' => false]);
            } else {
                $isPreferred = false;
            }

            $data = [
                'supplier_id' => $supplier->id,
                'sellable_type' => $sellable['type'],
                'sellable_id' => $sellable['id'],
                'product_id' => $sellable['product']->id,
                'variant_id' => $sellable['variant']?->id,
                'supplier_sku' => $input['supplierSku'] ?? $existing?->supplier_sku,
                'supplier_model' => $input['supplierModel'] ?? $existing?->supplier_model,
                'purchase_price_minor' => $priceMinor ?? $existing?->purchase_price_minor,
                'currency' => $input['currency'] ?? $existing?->currency ?? $supplier->default_currency,
                'min_order_qty' => $moq ?? $existing?->min_order_qty,
                'package_qty' => isset($input['packageQty']) && $input['packageQty'] !== ''
                    ? Qty::of($input['packageQty'])
                    : $existing?->package_qty,
                'lead_time_days' => $input['leadTimeDays'] ?? $existing?->lead_time_days,
                'is_active' => $isActive,
                'is_preferred' => $isPreferred,
            ];

            if ($existing === null) {
                $mapping = SupplierProduct::query()->create($data);
                $created = true;
            } else {
                $mapping = SupplierProduct::query()->whereKey($existing->id)->lockForUpdate()->firstOrFail();
                $mapping->fill($data)->save();
                $created = false;
            }

            $this->bumpVersion($mapping);

            return [$mapping, $created];
        });

        $this->emit(
            $this->request,
            AuditEvent::SupplierProductUpdated,
            'supplier_product.updated',
            'supplier_product',
            (string) $result[0]->id,
            [(string) $result[0]->product_id],
            $actor,
            hint: [],
            changedFields: ['supplier'],
            // Prices are confidential: audit records only that a price exists.
            auditMeta: [
                'supplier_id' => $result[0]->supplier_id,
                'sellable' => "{$result[0]->sellable_type}:{$result[0]->sellable_id}",
                'created' => $result[1],
                'priced' => $result[0]->purchase_price_minor !== null,
            ],
        );

        $this->invalidateInventory($this->cache, ['supplier', 'purchase']);

        return ['mapping' => $result[0], 'created' => $result[1]];
    }
}
