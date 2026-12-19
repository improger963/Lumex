<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The store settings document (real-backend parity tranche).
 *
 * One row holds the whole `StoreSettings` object the admin settings screens edit:
 * identity/contact copy, regions, shipping + payment availability, VAT, markup,
 * volume tiers, delivery rules and the owner's finance inputs nested under
 * `finance`. It is a document rather than a column-per-key table because the
 * client edits it as a single optimistic-versioned form, and `version` is what
 * `expectedVersion` conflicts are checked against — the same contract every other
 * admin aggregate uses.
 *
 * Nothing here fabricates business data: the row is created from
 * `database/seeders/data/store_settings_defaults.json` (the copy the storefront was
 * built against) and only staff writes change it afterwards.
 */
class StoreSetting extends Model
{
    /** The single document key the whole application uses. */
    public const GROUP_STORE = 'store';

    protected $table = 'store_settings';

    protected $fillable = ['group_key', 'data', 'version'];

    protected function casts(): array
    {
        return [
            'data' => 'array',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->group_key ??= self::GROUP_STORE;
        });
    }
}
