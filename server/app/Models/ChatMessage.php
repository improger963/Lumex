<?php

namespace App\Models;

use App\Enums\ChatSenderRole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One message in a support thread (V9 §3).
 *
 * Append-only by construction: there is no update or delete route, because a
 * support transcript that can be rewritten is not evidence. `sender_user_id`
 * records which staff member actually typed an `admin` message (the display name
 * is a snapshot so the thread survives the account), and a `system` message has
 * none — it is an automated acknowledgement, not someone's statement.
 */
class ChatMessage extends Model
{
    protected $table = 'chat_messages';

    // Append-only transcript: the table has a created_at and nothing else, so
    // Eloquent's automatic pair is off (an UPDATE route does not exist either).
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'conversation_id', 'sender_role', 'sender_name',
        'sender_user_id', 'text', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'sender_role' => ChatSenderRole::class,
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $message): void {
            $message->uuid ??= (string) Str::uuid();
            $message->created_at ??= now();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @return BelongsTo<ChatConversation, self> */
    public function conversation(): BelongsTo
    {
        return $this->belongsTo(ChatConversation::class, 'conversation_id');
    }
}
