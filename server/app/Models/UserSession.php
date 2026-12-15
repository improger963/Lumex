<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Session metadata row (identity §15).
 *
 * The Redis session store holds the actual payload; this table records what
 * the "Active sessions" screen needs: id, device label, timestamps. It is
 * safe to expose because the session id is opaque and never used for
 * authorization on its own (the HttpOnly cookie is).
 */
class UserSession extends Model
{
    public $incrementing = false;

    public $timestamps = false;

    protected $keyType = 'string';

    protected $table = 'user_sessions';

    protected $fillable = [
        'id',
        'user_id',
        'created_at',
        'last_used_at',
        'expires_at',
        'ip_address',
        'user_agent',
        'device_label',
    ];

    protected function casts(): array
    {
        return [
            'created_at' => 'datetime',
            'last_used_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->lt(Carbon::now());
    }
}
