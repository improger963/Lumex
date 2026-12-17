<?php

namespace App\Models;

use App\Enums\SupplierPaymentStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * Supplier payment document (V8.2.3 §12 / §13).
 *
 * Only a confirmed payment produces a financial posting. Allocations link the payment
 * to one or more payables; an unconfirmed payment has no journal entry.
 */
class SupplierPayment extends Model
{
    protected $fillable = [
        'payment_number', 'supplier_id', 'currency', 'amount_minor',
        'method_code', 'settlement_account_id', 'reference', 'supporting_document',
        'payment_date', 'status', 'notes', 'idempotency_key',
        'confirmed_by', 'confirmed_at', 'cancelled_by', 'cancelled_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => SupplierPaymentStatus::class,
            'payment_date' => 'date',
            'amount_minor' => 'integer',
            'confirmed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $p): void {
            $p->uuid ??= (string) Str::uuid();
            $p->status ??= SupplierPaymentStatus::Draft;
        });
    }

    public function allocatedMinor(): int
    {
        return (int) $this->allocations()->sum('allocated_minor');
    }

    public function unallocatedMinor(): int
    {
        return max(0, $this->amount_minor - $this->allocatedMinor());
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return HasMany<SupplierPaymentAllocation> */
    public function allocations(): HasMany
    {
        return $this->hasMany(SupplierPaymentAllocation::class);
    }

    /** @return BelongsTo<User> */
    public function confirmer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'confirmed_by');
    }
}
