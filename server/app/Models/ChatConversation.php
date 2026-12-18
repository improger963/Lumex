<?php

namespace App\Models;

use App\Enums\ChatConversationStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * One support conversation (V9 §3).
 *
 * Ownership is the security property that matters, and it is deliberately
 * over-determined: a thread belongs to a `user_id` when the visitor was signed
 * in, to a `visitor_id` always, and to an `order_id` when it is about a specific
 * order. A customer's browser keeps its visitor id across sign-in, so all three
 * resolve to the same person without ever granting access to somebody else's
 * thread — the engine checks every one of them and refuses on no match.
 *
 * `internal_notes` and the assignment columns are staff-only: ChatConversationResource
 * strips them for the visitor side, so one row can serve both endpoints.
 *
 * Threads are addressed by uuid (see the migration): a numeric id would make every
 * other conversation guessable from a chat URL or a channel name.
 */
class ChatConversation extends Model
{
    protected $table = 'chat_conversations';

    protected $fillable = [
        'uuid', 'visitor_id', 'user_id', 'order_id',
        'visitor_name', 'visitor_contact', 'visitor_contact_lower',
        'status', 'locale', 'assigned_manager_id', 'assigned_manager_name',
        'internal_notes', 'unread_by_admin', 'unread_by_visitor',
        'last_message_preview', 'last_message_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => ChatConversationStatus::class,
            'unread_by_admin' => 'integer',
            'unread_by_visitor' => 'integer',
            'last_message_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $conversation): void {
            $conversation->uuid ??= (string) Str::uuid();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @return BelongsTo<User, self> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Order, self> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<User, self> */
    public function assignedManager(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_manager_id');
    }

    /** @return HasMany<ChatMessage, self> */
    public function messages(): HasMany
    {
        return $this->hasMany(ChatMessage::class, 'conversation_id')->orderBy('created_at');
    }

    /**
     * Inbox list filter. `all`/empty means "no filter" because that is what the
     * admin status tabs send, and a chat status is never nullable.
     *
     * @param  Builder<self>  $query
     */
    public function scopeStatus(Builder $query, ?string $status): void
    {
        if ($status !== null && $status !== '' && $status !== 'all') {
            $query->where('status', $status);
        }
    }
}
