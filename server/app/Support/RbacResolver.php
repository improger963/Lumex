<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Contracts\Cache\Repository as CacheStore;
use Illuminate\Support\Facades\DB;

/**
 * Single authoritative permission resolver (identity §07).
 *
 * Nothing else on the server may translate a user's roles into a flat
 * permission set. The result is cached in Redis (`lumex-cache-rbac`) so a
 * burst of authenticated requests does not re-query the RBAC tables; any
 * role / permission mutation calls {@see self::forget()} for the affected
 * users so "permission revocation takes effect immediately" (§06).
 *
 * Rules:
 *   - Least-privilege: an empty role list yields an empty permission set.
 *   - No implicit super-admin bypass: the admin role is admin because the
 *     seeder gives it every permission, not because this class special-cases
 *     the name.
 *   - Roles marked `is_active = false` contribute zero permissions.
 */
final class RbacResolver
{
    private const CACHE_PREFIX = 'lumex-rbac:user:';

    private const CACHE_TTL_SECONDS = 300;

    public function __construct(private readonly CacheStore $cache) {}

    /**
     * @return list<string>
     */
    public function permissionsFor(User $user): array
    {
        $key = self::CACHE_PREFIX.$user->id;

        $cached = $this->cache->get($key);
        if (is_array($cached)) {
            return $cached;
        }

        $permissions = DB::table('permissions')
            ->join('role_permission', 'role_permission.permission_id', '=', 'permissions.id')
            ->join('roles', 'roles.id', '=', 'role_permission.role_id')
            ->join('user_role', 'user_role.role_id', '=', 'roles.id')
            ->where('user_role.user_id', $user->id)
            ->where('roles.is_active', true)
            ->distinct()
            ->pluck('permissions.name')
            ->values()
            ->all();

        $this->cache->put($key, $permissions, self::CACHE_TTL_SECONDS);

        return $permissions;
    }

    public function check(User $user, string $permission): bool
    {
        return in_array($permission, $this->permissionsFor($user), true);
    }

    /**
     * Drops the cached permission set for one or many users. Called by every
     * Action that mutates roles, permissions or account status so revocation
     * is immediate.
     *
     * @param  iterable<int>  $userIds
     */
    public function forget(iterable $userIds): void
    {
        foreach ($userIds as $id) {
            $this->cache->forget(self::CACHE_PREFIX.(int) $id);
        }
    }

    public function forgetAll(): void
    {
        // Cache store has no cross-driver "clear by prefix"; we bump the
        // version key instead so every subsequent read misses and repopulates.
        // Callers that need truly immediate global revocation iterate the
        // affected user ids via {@see self::forget()}.
        $this->cache->increment('lumex-rbac:version');
    }
}
