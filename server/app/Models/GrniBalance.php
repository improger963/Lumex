<?php

namespace App\Models;

use App\Enums\GrniStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * GRNI liability tracked per accepted goods receipt (V8.2.3 §05 / §06).
 *
 * received_minor is frozen at goods-receipt time (authoritative cost snapshot).
 * invoiced_minor grows as supplier invoices are recognised against this receipt.
 * The residual (received − invoiced − returned) is the outstanding GRNI obligation.
 */
class GrniBalance extends Model
{
    protected $table = 'supplier_grni_balances';

    protected $fillable = [
        'goods_receipt_id', 'purchase_order_id', 'supplier_id', 'currency',
        'received_minor', 'invoiced_minor', 'returned_minor', 'status', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => GrniStatus::class,
            'received_minor' => 'integer',
            'invoiced_minor' => 'integer',
            'returned_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $b): void {
            $b->uuid ??= (string) Str::uuid();
            $b->status ??= GrniStatus::Open;
        });
    }

    public function outstandingMinor(): int
    {
        return max(0, $this->received_minor - $this->invoiced_minor - $this->returned_minor);
    }

    public function refreshStatus(): void
    {
        $remaining = $this->outstandingMinor();
        $this->status = match (true) {
            $this->received_minor <= 0 => GrniStatus::Open,
            $remaining === 0 => GrniStatus::FullyInvoiced,
            $this->invoiced_minor > 0 || $this->returned_minor > 0 => GrniStatus::PartiallyInvoiced,
            default => GrniStatus::Open,
        };
    }

    /** @return BelongsTo<GoodsReceipt> */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(GoodsReceipt::class, 'goods_receipt_id');
    }

    /** @return BelongsTo<PurchaseOrder> */
    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }
}
