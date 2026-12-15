<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Named contact person of a supplier (Backend V4 §14). Private data.
 */
class SupplierContact extends Model
{
    protected $fillable = [
        'supplier_id', 'name', 'role', 'phone', 'email', 'is_primary', 'note',
    ];

    protected function casts(): array
    {
        return [
            'is_primary' => 'boolean',
        ];
    }

    /** @return BelongsTo<Supplier> */
    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }
}
