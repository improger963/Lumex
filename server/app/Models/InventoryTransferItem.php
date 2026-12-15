<?php

namespace App\Models;

use App\Support\Qty;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of a warehouse transfer (Backend V4 §12).
 *
 * requested ≤ dispatched and received ≤ dispatched are engine-enforced; the
 * difference dispatched − received is the explicit in-transit quantity that no
 * balance may count.
 */
class InventoryTransferItem extends Model
{
    protected $table = 'inventory_transfer_items';

    protected $fillable = [
        'transfer_id', 'sellable_type', 'sellable_id', 'product_id', 'variant_id',
        'requested_qty', 'dispatched_qty', 'received_qty',
    ];

    /** @return BelongsTo<InventoryTransfer> */
    public function transfer(): BelongsTo
    {
        return $this->belongsTo(InventoryTransfer::class, 'transfer_id');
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

    public function inTransitQty(): string
    {
        return Qty::sub((string) $this->dispatched_qty, (string) $this->received_qty);
    }

    public function isFullyReceived(): bool
    {
        return Qty::gte((string) $this->received_qty, (string) $this->dispatched_qty);
    }
}
