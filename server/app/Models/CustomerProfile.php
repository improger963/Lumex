<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Customer profile (identity §11).
 *
 * Private customer data: display name split, B2B fields, notification
 * preferences. Only the owner (and staff with the `customers` permission)
 * may read this projection — the UserResource never includes it, and
 * AccountController is the only writer for customers themselves.
 */
class CustomerProfile extends Model
{
    protected $fillable = [
        'user_id',
        'first_name',
        'last_name',
        'company_name',
        'tax_id',
        'preferred_language',
        'marketing_consent',
        'notification_preferences',
        'preferences',
        // V8.3 §3 — CRM extensions.
        'segment',
        'lifecycle_stage',
        'manager_id',
        'last_contacted_at',
    ];

    /** @var list<string> Retail / wholesale / VIP / business classification (V8.3 §3). */
    public const SEGMENTS = ['retail', 'wholesale', 'vip', 'business'];

    /** @var list<string> Lifecycle stage (V8.3 §3). */
    public const LIFECYCLE_STAGES = ['prospect', 'active', 'inactive', 'churned'];

    protected function casts(): array
    {
        return [
            'marketing_consent' => 'boolean',
            'notification_preferences' => 'array',
            'preferences' => 'array',
            // `last_contacted_at` is read as a Carbon instance (the CRM profile
            // projection calls toIso8601String() on it); without the cast it
            // stayed a raw string and every profile read died with an Error.
            'last_contacted_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Frontend-shaped projection: exactly the fields the SPA `BackendProfile`
     * interface expects (client/src/services/http/auth.ts).
     *
     * @return array{preferredLanguage: string, firstName: string|null, lastName: string|null, companyName: string|null, taxId: string|null, preferences: array<string, mixed>}
     */
    public function toWireShape(): array
    {
        return [
            'preferredLanguage' => $this->preferred_language ?: 'hy',
            'firstName' => $this->first_name,
            'lastName' => $this->last_name,
            'companyName' => $this->company_name,
            'taxId' => $this->tax_id,
            'preferences' => $this->preferences ?? [],
        ];
    }
}
