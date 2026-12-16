<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Immutable ordered line + product/commercial snapshot (§18/§19). */
class OrderItem extends Model
{
    protected $table = 'order_items';

    protected $fillable = [
        'order_id', 'product_id', 'variant_id', 'sellable_type', 'sellable_id',
        'sku', 'manufacturer_model', 'name_hy', 'name_ru', 'attributes_snapshot',
        'variant_config_snapshot', 'image_path', 'unit', 'quantity',
        'unit_base_minor', 'unit_applied_minor', 'line_discount_minor',
        'cart_allocation_minor', 'tax_alloc_minor', 'line_total_minor', 'currency',
        'cost_minor', 'commercial_refs', 'fulfilled_qty',
    ];

    protected function casts(): array
    {
        return [
            'attributes_snapshot' => 'array',
            'variant_config_snapshot' => 'array',
            'commercial_refs' => 'array',
            'quantity' => 'decimal:3',
            'fulfilled_qty' => 'decimal:3',
            'unit_base_minor' => 'integer',
            'unit_applied_minor' => 'integer',
            'line_discount_minor' => 'integer',
            'cart_allocation_minor' => 'integer',
            'tax_alloc_minor' => 'integer',
            'line_total_minor' => 'integer',
            'cost_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
