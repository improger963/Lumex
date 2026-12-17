<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * Internal CRM note attached to a customer User (V8.3 §3).
 * Author-only edit/delete; visible to any staff holding the `customers` permission.
 */
class CustomerNote extends Model
{
    public const KINDS = ['internal', 'call', 'meeting', 'email', 'note'];

    protected $table = 'customer_notes';

    protected $fillable = [
        'uuid', 'user_id', 'author_id', 'kind', 'body', 'is_pinned', 'pinned_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'is_pinned' => 'boolean',
            'pinned_at' => 'datetime',
            'user_id' => 'integer',
            'author_id' => 'integer',
            'version' => 'integer',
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
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }
}
