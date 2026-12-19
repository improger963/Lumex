<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * "Call me back" request from the public contact form.
 *
 * Mirrors CallbackRequest in the client types. A guest may submit one, so the
 * row stands on its own; when a signed-in customer asks, `user_id` links it to
 * the CRM without matching on a phone string.
 */
class CallbackRequest extends Model
{
    public const STATUSES = ['pending', 'handled'];

    protected $table = 'callback_requests';

    protected $fillable = [
        'uuid', 'name', 'phone', 'topic', 'message', 'user_id',
        'status', 'handled_by', 'handled_at',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'handled_by' => 'integer',
            'handled_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<User> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** @return BelongsTo<User> */
    public function handler(): BelongsTo
    {
        return $this->belongsTo(User::class, 'handled_by');
    }
}
