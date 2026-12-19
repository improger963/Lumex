<?php

namespace App\Models;

use App\Enums\AccountStatus;
use App\Enums\Permission;
use App\Support\RbacResolver;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

/**
 * LUMEX identity root (Backend V2 §03).
 *
 * Extends the framework user with:
 *   - Armenian phone + preferred locale (hy/ru).
 *   - Account lifecycle status (§10) and admin note.
 *   - Soft delete so business records (orders, audit, sessions) keep FKs.
 *   - A `MustVerifyEmail` contract used by the V2 email verification flow.
 *
 * Authorization helpers on this model are conveniences over
 * {@see RbacResolver}; nothing else is allowed to translate a user into a
 * permission set (identity §07: single authoritative permission resolver).
 */
class User extends Authenticatable implements MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable, SoftDeletes;

    protected $fillable = [
        'name',
        'email',
        'phone',
        'locale',
        'password',
        'status',
        'blocked_at',
        'blocked_reason',
        'last_login_at',
        'password_changed_at',
        'must_change_password',
        'admin_note',
        'email_verified_at',
    ];

    protected $hidden = [
        'password',
        'remember_token',
        'blocked_reason',
        'admin_note',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'last_login_at' => 'datetime',
            'password_changed_at' => 'datetime',
            'blocked_at' => 'datetime',
            'deleted_at' => 'datetime',
            'must_change_password' => 'boolean',
            'status' => AccountStatus::class,
        ];
    }

    /* ---------------------------------------------------------------------
     |  Relationships
     | ------------------------------------------------------------------ */

    /** @return HasOne<CustomerProfile> */
    public function profile(): HasOne
    {
        return $this->hasOne(CustomerProfile::class);
    }

    /** @return BelongsToMany<Role> */
    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'user_role')
            ->withPivot(['granted_at', 'granted_by']);
    }

    /** @return HasMany<UserSession> */
    public function sessionsLog(): HasMany
    {
        return $this->hasMany(UserSession::class, 'user_id');
    }

    /** @return HasMany<AuditLog> */
    public function auditTrail(): HasMany
    {
        return $this->hasMany(AuditLog::class, 'actor_id');
    }

    /**
     * Orders placed while signed in. Guests keep their own orders via
     * `guest_access_token`; `user_id` stays null for those, which is why the
     * finance reports filter `whereNotNull('user_id')` before counting.
     *
     * @return HasMany<Order>
     */
    public function orders(): HasMany
    {
        return $this->hasMany(Order::class, 'user_id');
    }

    /* ---------------------------------------------------------------------
     |  Scopes
     | ------------------------------------------------------------------ */

    /** @param  Builder<static>  $query */
    public function scopeActive(Builder $query): void
    {
        $query->where('status', AccountStatus::Active->value);
    }

    /** @param  Builder<static>  $query */
    public function scopeStaff(Builder $query): void
    {
        $query->whereHas('roles', fn (Builder $q) => $q->whereIn('name', ['admin', 'manager']));
    }

    /* ---------------------------------------------------------------------
     |  Authorization helpers
     | ------------------------------------------------------------------ */

    /**
     * Machine-readable role slugs (customer/manager/admin). Empty for
     * accounts without an explicit role assignment — the RbacResolver treats
     * those as "no capabilities".
     *
     * @return list<string>
     */
    public function roleNames(): array
    {
        if ($this->relationLoaded('roles')) {
            return $this->roles->pluck('name')->all();
        }

        return $this->roles()->pluck('name')->all();
    }

    /** Frontend `role` legacy field — highest-authority role (admin > manager > customer). */
    public function primaryRole(): string
    {
        $names = $this->roleNames();

        return match (true) {
            in_array('admin', $names, true) => 'admin',
            in_array('manager', $names, true) => 'manager',
            default => 'customer',
        };
    }

    /**
     * Flat permission set (single authoritative resolver).
     *
     * @return list<Permission::*>
     */
    public function permissions(): array
    {
        return app(RbacResolver::class)->permissionsFor($this);
    }

    public function canPermission(string $permission): bool
    {
        return app(RbacResolver::class)->check($this, $permission);
    }

    public function isStaff(): bool
    {
        return array_intersect(['admin', 'manager'], $this->roleNames()) !== [];
    }

    public function isBlocked(): bool
    {
        return $this->status !== AccountStatus::Active;
    }

    /* ---------------------------------------------------------------------
     |  Presentation helpers
     | ------------------------------------------------------------------ */

    public function hasVerifiedEmail(): bool
    {
        // Bypass model-strictness: freshly created users may not have the
        // column hydrated yet, which is equivalent to "not verified".
        return ($this->attributes['email_verified_at'] ?? null) !== null;
    }
}
