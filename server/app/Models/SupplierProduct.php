<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Supplier-side mapping of a LUMEX sellable item (Backend V4 §15).
 *
 * One sellable may have many suppliers; supplier SKU/model/price/MOQ/lead time
 * stay supplier-specific and CONFIDENTIAL — purchase prices never ride public
 * responses and never auto-change selling prices (§15). At most one active
 * mapping per sellable may be flagged is_preferred (action-enforced).
 */
class SupplierProduct extends Model
{
    protected $fillable = [
        'supplier_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'supplier_sku', 'supplier_model', 'purchase_price_minor', 'currency',
        'min_order_qty', 'package_qty', 'lead_time_days',
        'is_active', 'is_preferred', 'last_purchased_at', 'last_purchase_price_minor',
    ];

    protected function casts(): array
    {
        return [
            'purchase_price_minor' => 'integer',
            'last_purchase_price_minor' => 'integer',
            'last_purchased_at' => 'datetime',
            'is_active' => 'boolean',
            'is_preferred' => 'boolean',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<ProductVariant> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }
}
