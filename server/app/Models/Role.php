<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * Named role (identity §07).
 *
 * Roles group permissions and are assigned to users through the `user_role`
 * pivot. System roles (admin, manager, customer) are seeded and cannot be
 * deleted. Custom roles are allowed and go through the same resolver path
 * as seeded ones (see App\Support\RbacResolver) — there is no implicit
 * "super-admin bypass".
 */
class Role extends Model
{
    protected $fillable = [
        'name',
        'label',
        'description',
        'is_system',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_system' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    /** @return BelongsToMany<Permission> */
    public function permissions(): BelongsToMany
    {
        return $this->belongsToMany(Permission::class, 'role_permission');
    }

    /** @return BelongsToMany<User> */
    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'user_role')
            ->withPivot(['granted_at', 'granted_by']);
    }
}
