<?php

namespace App\Models;

use App\Enums\TaxMode;
use App\Support\Qty;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Effective-dated tax configuration (Backend V5 §21).
 *
 * Rates are never hardcoded in checkout paths: the quote engine resolves the
 * single active default (or region match) whose window covers "now" and fails
 * closed to TaxMode::None behavior with a reported gap when nothing is
 * configured — an unverified rate is never invented.
 */
class TaxConfiguration extends Model
{
    protected $table = 'tax_configurations';

    protected $fillable = [
        'name', 'mode', 'rate', 'currency', 'region', 'is_default', 'is_active',
        'effective_from', 'effective_to', 'notes', 'version', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'mode' => TaxMode::class,
            'rate' => 'decimal:2',
            'is_default' => 'boolean',
            'is_active' => 'boolean',
            'effective_from' => 'datetime',
            'effective_to' => 'datetime',
            'version' => 'integer',
        ];
    }

    public function scopeOpen(Builder $query, ?\DateTimeInterface $at = null): Builder
    {
        $at ??= now();

        return $query->where('is_active', true)
            ->where('effective_from', '<=', $at)
            ->where(fn (Builder $q) => $q->whereNull('effective_to')->orWhere('effective_to', '>', $at));
    }

    /** Rate as exact basis points of percent (20.00 % → 2000) for integer math. */
    public function rateBps(): int
    {
        return (int) Qty::mul($this->rate ?? '0', '100');
    }
}
