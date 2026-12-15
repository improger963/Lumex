<?php

namespace App\Enums;

/**
 * Account lifecycle status (identity §03, §10).
 *
 * Only `active` accounts may authenticate. `suspended` and `archived`
 * accounts are refused at login with a machine-readable error code; all
 * their server-side sessions are revoked on the transition (see
 * App\Actions\SuspendUserAccount). Prefer suspension / archive over hard
 * delete so business records (orders, audit) keep their FK valid.
 */
enum AccountStatus: string
{
    case Active = 'active';
    case Suspended = 'suspended';
    case Archived = 'archived';

    public function label(): string
    {
        return match ($this) {
            self::Active => __('auth.status.active'),
            self::Suspended => __('auth.status.suspended'),
            self::Archived => __('auth.status.archived'),
        };
    }

    public function canAuthenticate(): bool
    {
        return $this === self::Active;
    }
}
