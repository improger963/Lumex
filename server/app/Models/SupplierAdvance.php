<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Per-supplier advance balance (V8.2.3 §15).
 *
 * advanced_minor is the cumulative amount paid to the supplier ahead of any invoice.
 * allocated_minor is how much has been applied against recognized payables.
 * available = advanced − allocated (never negative).
 */
class SupplierAdvance extends Model
{
    protected $fillable = [
        'supplier_id', 'currency',
        'advanced_minor', 'allocated_minor', 'status', 'version',
    ];

    protected function casts(): array
    {
        return [
            'advanced_minor' => 'integer',
            'allocated_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $a): void {
            $a->uuid ??= (string) Str::uuid();
            $a->status ??= 'active';
        });
    }

    public function availableMinor(): int
    {
        return max(0, $this->advanced_minor - $this->allocated_minor);
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }
}
