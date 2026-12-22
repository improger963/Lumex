<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Warehouse root — Phase 02: warehouse management was retired.
 *
 * The single active row is the logical stock warehouse (code
 * LUMEX-STOCK, created by migration 2026_12_22_000200) that every balance
 * and movement resolves through InventoryEngine. All other rows are
 * immutable archive history; the relations below exist only to answer
 * archival questions and are never written by active business operations.
 */
class Warehouse extends Model
{
    protected $fillable = [
        'code', 'name', 'address', 'phone', 'email',
        'is_active', 'is_default', 'notes', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'is_default' => 'boolean',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<User> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return HasMany<InventoryBalance> */
    public function balances(): HasMany
    {
        return $this->hasMany(InventoryBalance::class);
    }

    /** @return HasMany<InventoryMovement> */
    public function movements(): HasMany
    {
        return $this->hasMany(InventoryMovement::class);
    }

    /** @return HasMany<InventoryTransfer> */
    public function outgoingTransfers(): HasMany
    {
        return $this->hasMany(InventoryTransfer::class, 'from_warehouse_id');
    }

    /** @return HasMany<InventoryTransfer> */
    public function incomingTransfers(): HasMany
    {
        return $this->hasMany(InventoryTransfer::class, 'to_warehouse_id');
    }

    /** @return Builder<self> */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }

    public function hasInventoryHistory(): bool
    {
        return $this->movements()->exists()
            || $this->balances()->exists()
            || $this->outgoingTransfers()->exists()
            || $this->incomingTransfers()->exists();
    }
}
