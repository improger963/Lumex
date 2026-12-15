<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * Dotted capability string (identity §08).
 *
 * Examples: `dashboard`, `orders.fulfill`, `products.costPrice`,
 * `content.homeBuilder`. These are the same tokens the frontend uses in
 * `client/src/lib/permissions.ts` (single source of truth for the SPA). The
 * server treats them as opaque strings — no runtime parsing.
 */
class Permission extends Model
{
    protected $fillable = [
        'name',
        'domain',
        'description',
    ];

    /** @return BelongsToMany<Role> */
    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'role_permission');
    }
}
