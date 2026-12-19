<?php

namespace App\Models;

use App\Enums\InAppNotificationType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/**
 * One entry in the notification bell (V9 §3).
 *
 * A notification is claimed by user id, the signed-in account's own email, or a
 * server-bound visitor cookie (audit F08) — the ownership keys NotificationCenter
 * rebuilds from credentials, never from caller-supplied parameters. A guest who
 * placed an order without an account claims entries through the encrypted
 * GuestAccess cookie issued at placement; a signed-in customer sees alerts
 * raised from another device. Titles and bodies keep both locales because the
 * reader may switch language between receiving and opening.
 *
 * It is intentionally NOT the delivery log: whether an email or SMS actually left
 * the building is OutboxMessage's business, and a bell entry can exist for a
 * customer who opted out of both channels.
 */
class InAppNotification extends Model
{
    protected $table = 'in_app_notifications';

    public const PER_PAGE = 50;

    // The bell is append-only: an entry is created once and only its read flag
    // changes, so the table keeps a created_at and no updated_at pair.
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'user_id', 'recipient_email', 'visitor_id', 'type',
        'title', 'body', 'link_url', 'related_entity_type', 'related_entity_id',
        'read', 'read_at', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'type' => InAppNotificationType::class,
            'title' => 'array',
            'body' => 'array',
            'read' => 'boolean',
            'read_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $notification): void {
            $notification->uuid ??= (string) Str::uuid();
            $notification->created_at ??= now();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /**
     * Does this recipient identity own the notification? (ownership, not permission)
     * The email bucket only ever carries a session-verified account address —
     * NotificationCenter::identity() never fills it from request input (audit F08).
     */
    public function ownedBy(array $identity): bool
    {
        $userId = $identity['userId'] ?? null;
        if ($userId !== null && $this->user_id !== null && (string) $this->user_id === (string) $userId) {
            return true;
        }

        $email = mb_strtolower(trim((string) ($identity['email'] ?? '')));
        if ($email !== '' && $this->recipient_email !== null
            && mb_strtolower(trim((string) $this->recipient_email)) === $email) {
            return true;
        }

        $visitorId = $identity['visitorId'] ?? null;

        return $visitorId !== null && $this->visitor_id !== null && $this->visitor_id === $visitorId;
    }
}
