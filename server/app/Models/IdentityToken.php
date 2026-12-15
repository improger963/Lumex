<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Single-use authentication token (identity §12, §13).
 *
 * Backs email verification and password recovery. The raw token is issued
 * once, delivered out-of-band (email via Mailpit in dev) and NEVER stored —
 * only its SHA-256 hash is persisted. Tokens are consumed atomically:
 * {@see self::consume()} matches on hash + unconsumed + unexpired, and
 * stamps `consumed_at` in the same statement.
 */
class IdentityToken extends Model
{
    public const PURPOSE_PASSWORD_RESET = 'password_reset';

    public const PURPOSE_EMAIL_VERIFICATION = 'email_verification';

    protected $table = 'identity_tokens';

    public $timestamps = false;

    protected $fillable = [
        'user_id',
        'purpose',
        'token_hash',
        'expires_at',
        'consumed_at',
        'request_id',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'consumed_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Issues a fresh raw token, stores only its hash and returns
     * [$rawToken, $record]. Callers send $rawToken to the user; only $record
     * hits the database.
     *
     * @return array{0: string, 1: self}
     */
    public static function issue(
        User $user,
        string $purpose,
        int $ttlMinutes,
        ?string $requestId = null,
    ): array {
        $raw = (string) Str::random(48);
        $record = self::query()->create([
            'user_id' => $user->id,
            'purpose' => $purpose,
            'token_hash' => hash('sha256', $raw),
            'expires_at' => Carbon::now()->addMinutes($ttlMinutes),
            'request_id' => $requestId,
            'created_at' => Carbon::now(),
        ]);

        return [$raw, $record];
    }

    /**
     * Atomically consumes the token for a purpose; returns the owning user
     * on success or null on any failure (unknown token, wrong purpose,
     * expired, already consumed). Callers MUST treat null identically to
     * prevent enumeration.
     */
    public static function consume(string $rawToken, string $purpose): ?User
    {
        $hash = hash('sha256', $rawToken);
        $now = Carbon::now();

        $updated = self::query()
            ->where('token_hash', $hash)
            ->where('purpose', $purpose)
            ->whereNull('consumed_at')
            ->where('expires_at', '>', $now)
            ->update(['consumed_at' => $now]);

        if ($updated !== 1) {
            return null;
        }

        $record = self::query()->where('token_hash', $hash)->first();

        return $record?->user;
    }
}
