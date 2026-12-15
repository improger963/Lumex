<?php

namespace App\Models;

use App\Support\Qty;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One ordered line of a purchase order (Backend V4 §16 / §17).
 *
 * unit_price_minor is the approved commercial snapshot — receipts may never
 * silently modify it (§17). qty_received only moves through posted receipts.
 */
class PurchaseOrderItem extends Model
{
    protected $fillable = [
        'purchase_order_id', 'supplier_product_id', 'sellable_type', 'sellable_id',
        'product_id', 'variant_id', 'qty_ordered', 'qty_received',
        'unit_price_minor', 'discount_minor', 'tax_rate', 'line_total_minor',
    ];

    protected function casts(): array
    {
        return [
            'supplier_product_id' => 'integer',
            'unit_price_minor' => 'integer',
            'discount_minor' => 'integer',
            'line_total_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<PurchaseOrder> */
    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    /** @return BelongsTo<SupplierProduct> */
    public function supplierProduct(): BelongsTo
    {
        return $this->belongsTo(SupplierProduct::class);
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

    public function outstandingQty(): string
    {
        return Qty::sub((string) $this->qty_ordered, (string) $this->qty_received);
    }
}
