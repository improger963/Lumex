<?php

namespace App\Models;

use App\Enums\TelegramEventType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Staff-facing Telegram copy: one hy/ru title + body per event type
 * (Telegram Business Notification Center §3).
 *
 * The staff-side counterpart of {@see NotificationTemplate}: the exported JSON
 * fixture is the floor and a stored row overrides it, and a fallback template
 * is deliberately an UNSAVED model — persisting defaults on first read would
 * turn every unseeded install into an "admin edited this template" record.
 *
 * `key` is the {@see TelegramEventType} value, which is also what an
 * `outbox_messages` telegram row carries as its template_key.
 */
class TelegramTemplate extends Model
{
    protected $table = 'telegram_templates';

    protected $fillable = [
        'key', 'category', 'title', 'body', 'variables',
        'version', 'updated_by', 'updated_by_id',
    ];

    protected function casts(): array
    {
        return [
            'title' => 'array',
            'body' => 'array',
            'variables' => 'array',
            'version' => 'integer',
        ];
    }

    public function getRouteKeyName(): string
    {
        return 'key';
    }

    /** @return BelongsTo<User, self> */
    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by_id');
    }
}
