<?php

namespace App\Models;

use App\Enums\SupplierCreditStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Supplier credit (V8.2.3 §17).
 *
 * Arises from supplier returns or agreed adjustments. Represents an amount
 * the supplier owes back — may be allocated against future payables or refunded.
 */
class SupplierCredit extends Model
{
    protected $fillable = [
        'credit_number', 'supplier_id', 'supplier_return_id', 'supplier_invoice_id',
        'currency', 'amount_minor', 'allocated_minor', 'status',
        'notes', 'idempotency_key', 'issued_by', 'issued_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => SupplierCreditStatus::class,
            'amount_minor' => 'integer',
            'allocated_minor' => 'integer',
            'issued_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $c): void {
            $c->uuid ??= (string) Str::uuid();
            $c->status ??= SupplierCreditStatus::Issued;
        });
    }

    public function availableMinor(): int
    {
        return max(0, $this->amount_minor - $this->allocated_minor);
    }

    public function refreshStatus(): void
    {
        $this->status = match (true) {
            $this->allocated_minor >= $this->amount_minor => SupplierCreditStatus::FullyApplied,
            $this->allocated_minor > 0 => SupplierCreditStatus::PartiallyApplied,
            default => $this->status,
        };
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return BelongsTo<SupplierReturn> */
    public function supplierReturn(): BelongsTo
    {
        return $this->belongsTo(SupplierReturn::class);
    }

    /** @return BelongsTo<SupplierInvoice> */
    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }
}
