<?php

namespace App\Models;

use App\Enums\SupplierPayableStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * Supplier payable obligation (V8.2.3 §11).
 *
 * Created when an invoice is recognized; settled through payment allocations.
 * Direct balance editing is forbidden — only allocation operations move the marks.
 */
class SupplierPayable extends Model
{
    protected $fillable = [
        'supplier_invoice_id', 'supplier_id', 'currency',
        'obligated_minor', 'settled_minor', 'due_date', 'status', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => SupplierPayableStatus::class,
            'due_date' => 'date',
            'obligated_minor' => 'integer',
            'settled_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $p): void {
            $p->uuid ??= (string) Str::uuid();
            $p->status ??= SupplierPayableStatus::Open;
        });
    }

    public function outstandingMinor(): int
    {
        return max(0, $this->obligated_minor - $this->settled_minor);
    }

    public function isOverdue(): bool
    {
        return $this->due_date !== null
            && $this->due_date->isPast()
            && ! $this->status->isSettled();
    }

    public function refreshStatus(): void
    {
        $this->status = match (true) {
            $this->obligated_minor <= 0 => SupplierPayableStatus::Open,
            $this->settled_minor >= $this->obligated_minor => SupplierPayableStatus::Settled,
            $this->settled_minor > 0 => SupplierPayableStatus::PartiallySettled,
            default => SupplierPayableStatus::Open,
        };
    }

    /** @return BelongsTo<SupplierInvoice> */
    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return HasMany<SupplierPaymentAllocation> */
    public function allocations(): HasMany
    {
        return $this->hasMany(SupplierPaymentAllocation::class, 'supplier_payable_id');
    }
}
