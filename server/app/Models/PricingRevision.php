<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Bumpable pricing revision counter (Backend V5 §24 / §34).
 *
 * Every pricing-relevant write (price edit, promotion activation, coupon
 * change, tax update) bumps the 'global' row in its transaction; quotes store
 * the revision they were computed against, making staleness a deterministic
 * integer comparison instead of cache timing, and Redis price families key on
 * it so a stale checkout price cannot survive an invalidation race.
 */
class PricingRevision extends Model
{
    protected $table = 'pricing_revisions';

    protected $fillable = ['key', 'revision', 'bumped_at'];

    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'bumped_at' => 'datetime',
        ];
    }

    /** Atomic bump — returns the new revision under a row lock. */
    public static function bump(string $key = 'global'): int
    {
        $row = static::query()->lockForUpdate()->firstOrNew(['key' => $key]);
        $row->revision = (int) ($row->revision ?? 0) + 1;
        $row->bumped_at = now();
        $row->save();

        return $row->revision;
    }

    public static function current(string $key = 'global'): int
    {
        return (int) (static::query()->where('key', $key)->value('revision') ?? 0);
    }
}
