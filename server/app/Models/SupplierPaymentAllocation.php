<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Links a supplier payment to a supplier payable (V8.2.3 §14).
 *
 * source_event_id is the idempotency key for the advance-allocation posting
 * (used only when this allocation settles an advance, not a direct cash payment).
 */
class SupplierPaymentAllocation extends Model
{
    protected $fillable = [
        'supplier_payment_id', 'supplier_payable_id', 'allocated_minor', 'source_event_id',
    ];

    protected function casts(): array
    {
        return [
            'allocated_minor' => 'integer',
        ];
    }

    /** @return BelongsTo<SupplierPayment> */
    public function payment(): BelongsTo
    {
        return $this->belongsTo(SupplierPayment::class, 'supplier_payment_id');
    }

    /** @return BelongsTo<SupplierPayable> */
    public function payable(): BelongsTo
    {
        return $this->belongsTo(SupplierPayable::class, 'supplier_payable_id');
    }
}
