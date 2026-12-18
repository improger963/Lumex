<?php

namespace App\Listeners;

use App\Events\ChatEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a ChatEvent into an append-only audit_logs row (V9 §3).
 *
 * Chat needs the trail more than most domains: a manager reading a customer's
 * transcript is an access to personal data, not a mutation, so
 * ChatConversationRead is recorded on its own and every write here carries the
 * thread uuid as the target. Only the thread-facing half of each paired dispatch
 * carries `$audit`, so one mutation still produces exactly one row.
 *
 * The transcript itself is never copied into metadata — chat_messages rows are
 * immutable evidence already, and duplicating customer text into the audit log
 * would widen the surface that has to be protected. `visitorName` is kept because
 * the admin timeline shows who a thread belonged to after the row is gone.
 */
final class RecordChatAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'text', 'message', 'transcript', 'visitor_contact', 'contact', 'phone', 'email',
    ];

    public function handle(ChatEvent $event): void
    {
        if ($event->audit === null) {
            return;
        }

        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
            'target_user_id' => null,
            'target_type' => 'chat',
            'target_id' => $event->targetId ?? $event->conversationUuid,
            'event' => $event->audit->value,
            'request_id' => $event->requestId,
            'ip_address' => request()->ip(),
            'user_agent' => ($ua = request()->userAgent()) !== null ? mb_substr($ua, 0, 512) : null,
            'metadata' => $this->sanitize($event->auditMeta),
        ]);
    }

    /**
     * @param  array<string, mixed>  $metadata
     * @return array<string, mixed>
     */
    private function sanitize(array $metadata): array
    {
        foreach (self::SECRET_KEYS as $key) {
            unset($metadata[$key], $metadata[strtolower($key)]);
        }

        return $metadata;
    }
}
