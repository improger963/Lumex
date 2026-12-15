<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\SupplierProduct;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Supplier→sellable mapping projection (V4 §16 / §23). All pricing is
 * confidential: purchasePrice / lastPurchasePrice surface only for a
 * products.costPrice holder (§24).
 *
 * @mixin SupplierProduct
 */
final class SupplierProductResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var SupplierProduct $sp */
        $sp = $this->resource;
        $costed = $this->maySeeCost($request);

        return [
            'id' => (string) $sp->id,
            'supplierId' => (string) $sp->supplier_id,
            'supplierName' => $sp->supplier?->name,
            'sellableType' => $sp->sellable_type,
            'sellableId' => (string) $sp->sellable_id,
            'productId' => (string) $sp->product_id,
            'variantId' => $sp->variant_id !== null ? (string) $sp->variant_id : null,
            'sku' => $sp->variant?->sku ?? $sp->product?->sku,
            'supplierSku' => $sp->supplier_sku,
            'supplierModel' => $sp->supplier_model,
            'currency' => $sp->currency,
            'purchasePrice' => $costed ? $this->major($sp->purchase_price_minor) : null,
            'lastPurchasePrice' => $costed ? $this->major($sp->last_purchase_price_minor) : null,
            'minOrderQty' => $this->qty($sp->min_order_qty),
            'packageQty' => $this->qty($sp->package_qty),
            'leadTimeDays' => $sp->lead_time_days !== null ? (int) $sp->lead_time_days : null,
            'isActive' => (bool) $sp->is_active,
            'isPreferred' => (bool) $sp->is_preferred,
            'version' => (int) $sp->version,
            'createdAt' => $sp->created_at?->toIso8601String(),
            'updatedAt' => $sp->updated_at?->toIso8601String(),
        ];
    }
}
