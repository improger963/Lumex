<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * A short-lived, single-use Telegram linking code (Telegram Business
 * Notification Center §4).
 *
 * Codes are issued by authenticated staff accounts from the admin interface or
 * the account screen and consumed once by `/connect <code>` on the verified
 * webhook. Only the SHA-256 hash is stored: the plaintext exists exactly once
 * (in the issuing response), so a database leak hands out nothing usable.
 * Expiry is enforced on consume, never by a sweeper — an expired row is inert
 * because {@see TelegramBindingCode::isConsumable()} answers false, and the
 * unique hash column means a spent code can never be replayed.
 */
class TelegramBindingCode extends Model
{
    protected $table = 'telegram_binding_codes';

    protected $fillable = [
        'uuid', 'user_id', 'code_hash', 'expires_at', 'used_at', 'attempts',
    ];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'used_at' => 'datetime',
            'attempts' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $code): void {
            $code->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<User, self> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function isConsumable(): bool
    {
        return $this->used_at === null
            && $this->expires_at !== null
            && $this->expires_at->isFuture();
    }
}
