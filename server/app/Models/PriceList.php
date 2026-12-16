<?php

namespace App\Models;

use App\Enums\PriceListType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Named price list (Backend V5 §07).
 *
 * Selection among active lists for a sellable is deterministic: lowest
 * priority number wins, then lowest id — the engine never "guesses" a list.
 * The RETAIL list mirrors stored base prices; a list row existing without
 * items changes nothing (§06: no price is invented).
 */
class PriceList extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'code', 'name', 'type', 'currency', 'priority', 'is_active',
        'valid_from', 'valid_to', 'notes', 'version', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'type' => PriceListType::class,
            'priority' => 'integer',
            'is_active' => 'boolean',
            'valid_from' => 'datetime',
            'valid_to' => 'datetime',
            'version' => 'integer',
        ];
    }

    /** @return HasMany<PriceListItem> */
    public function items(): HasMany
    {
        return $this->hasMany(PriceListItem::class);
    }

    /** @return HasMany<VolumePriceTier> */
    public function tiers(): HasMany
    {
        return $this->hasMany(VolumePriceTier::class);
    }

    /** Lists effective at $at (inclusive window, UTC timestamps). */
    public function isOpenAt(\DateTimeInterface|string|null $at): bool
    {
        $ts = is_string($at) ? strtotime($at) : ($at?->getTimestamp() ?? time());

        return $this->is_active
            && ($this->valid_from === null || $this->valid_from->getTimestamp() <= $ts)
            && ($this->valid_to === null || $this->valid_to->getTimestamp() > $ts);
    }
}
