<?php

namespace App\Models;

use App\Enums\SupplierInvoiceStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Str;

/**
 * Operational supplier invoice document (V8.2.3 §07 / §09).
 *
 * The invoice_number is the supplier's own reference — uniqueness is scoped to
 * (supplier_id, invoice_number, currency) so the same supplier may issue the same
 * number in different currencies. Recognized invoices have an immutable financial
 * snapshot; commercial fields are frozen after recognition.
 */
class SupplierInvoice extends Model
{
    protected $fillable = [
        'invoice_number', 'supplier_id', 'purchase_order_id', 'currency',
        'invoice_date', 'due_date',
        'subtotal_minor', 'discount_minor', 'tax_minor', 'additional_charges_minor', 'total_minor',
        'status', 'notes', 'reference_document', 'match_result', 'idempotency_key',
        'submitted_by', 'submitted_at', 'approved_by', 'approved_at',
        'recognized_at', 'cancelled_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => SupplierInvoiceStatus::class,
            'invoice_date' => 'date',
            'due_date' => 'date',
            'subtotal_minor' => 'integer',
            'discount_minor' => 'integer',
            'tax_minor' => 'integer',
            'additional_charges_minor' => 'integer',
            'total_minor' => 'integer',
            'match_result' => 'array',
            'submitted_at' => 'datetime',
            'approved_at' => 'datetime',
            'recognized_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $inv): void {
            $inv->uuid ??= (string) Str::uuid();
            $inv->status ??= SupplierInvoiceStatus::Draft;
        });
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    /** @return BelongsTo<PurchaseOrder> */
    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    /** @return HasMany<SupplierInvoiceLine> */
    public function lines(): HasMany
    {
        return $this->hasMany(SupplierInvoiceLine::class);
    }

    /** @return HasOne<SupplierPayable> */
    public function payable(): HasOne
    {
        return $this->hasOne(SupplierPayable::class);
    }

    /** @return BelongsTo<User> */
    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }
}
