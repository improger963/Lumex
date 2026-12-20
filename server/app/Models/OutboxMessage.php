<?php

namespace App\Models;

use App\Enums\NotificationChannel;
use App\Enums\OutboxStatus;
use App\Support\TemplateKeyCast;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/**
 * One outbound email/SMS attempt (V9 §3).
 *
 * This table is simultaneously the queue and the audit trail, which is what makes
 * the admin outbox honest: a row is created at enqueue time with the rendered copy
 * and the recipient, and only the transport worker moves it to `sent` — from its
 * own success response. `error` carries the transport's message, `attempts` counts
 * hand-offs, and `available_at` implements retry backoff without a second table.
 *
 * `vars` is stored so a manual resend re-renders against the CURRENT template
 * rather than replaying copy an admin has since corrected.
 */
class OutboxMessage extends Model
{
    protected $table = 'outbox_messages';

    protected $fillable = [
        'uuid', 'channel', 'recipient', 'recipient_norm', 'user_id',
        'template_key', 'locale', 'subject', 'body', 'vars',
        'status', 'error', 'attempts', 'resent_count', 'available_at',
        'transport_message_id', 'related_entity_type', 'related_entity_id',
        'idempotency_key', 'sent_at',
    ];

    protected function casts(): array
    {
        return [
            'channel' => NotificationChannel::class,
            // Two closed vocabularies share this column (customer template keys
            // and staff Telegram event types) — see App\Support\TemplateKeyCast.
            'template_key' => TemplateKeyCast::class,
            'status' => OutboxStatus::class,
            'vars' => 'array',
            'attempts' => 'integer',
            'resent_count' => 'integer',
            'available_at' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $message): void {
            $message->uuid ??= (string) Str::uuid();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @param  Builder<self>  $query  rows due for a delivery attempt, in order */
    public function scopeDue(Builder $query): void
    {
        $query->where('status', OutboxStatus::Queued->value)
            ->where(fn (Builder $q) => $q->whereNull('available_at')->orWhere('available_at', '<=', now()))
            ->orderBy('id');
    }
}
