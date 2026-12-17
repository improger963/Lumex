<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Payment method (§08): configurable, localized, provider-agnostic.
 * Methods are disabled until their provider is configured (§11); online providers
 * stay inactive until official credentials arrive. Money is integer minor; limits
 * are optional (min/max). Compatible delivery methods are explicit, not inferred.
 */
class PaymentMethod extends Model
{
    protected $table = 'payment_methods';

    protected $fillable = [
        'uuid', 'code', 'kind', 'provider', 'name_hy', 'name_ru',
        'instructions_hy', 'instructions_ru', 'is_active', 'display_order',
        'currencies', 'min_amount_minor', 'max_amount_minor',
        'compatible_delivery_methods', 'customer_eligibility', 'config_ref', 'version',
    ];

    protected function casts(): array
    {
        return [
            'name_hy' => 'array',
            'name_ru' => 'array',
            'instructions_hy' => 'array',
            'instructions_ru' => 'array',
            'is_active' => 'boolean',
            'currencies' => 'array',
            'compatible_delivery_methods' => 'array',
            'customer_eligibility' => 'array',
            'config_ref' => 'array',
            'min_amount_minor' => 'integer',
            'max_amount_minor' => 'integer',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $method): void {
            $method->uuid ??= (string) Str::uuid();
        });
    }

    /** @return HasMany<PaymentIntent> */
    public function intents(): HasMany
    {
        return $this->hasMany(PaymentIntent::class, 'method_code', 'code');
    }

    public function isActive(): bool
    {
        return (bool) $this->is_active;
    }

    public function isOnline(): bool
    {
        return $this->kind === 'online';
    }
}
