<?php

namespace App\Listeners;

use App\Events\IdentityEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns IdentityEvent into an append-only audit_logs row.
 *
 * Synchronous dispatch (no queue) — the audit trail must exist even if the
 * Redis queue is unreachable, and every writer already runs inside a
 * database transaction. Actions supply already-redacted metadata; this
 * listener refuses any payload that looks credential-shaped as a defensive
 * second layer.
 */
final class RecordAuditEvent
{
    private const SECRET_KEYS = [
        'password',
        'currentPassword',
        'newPassword',
        'password_confirmation',
        'token',
        'csrf',
        'session',
        'cookie',
        'authorization',
    ];

    public function handle(IdentityEvent $event): void
    {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
            'target_user_id' => $event->target?->id,
            'target_type' => $event->target ? 'user' : null,
            'target_id' => $event->target?->id !== null ? (string) $event->target->id : null,
            'event' => $event->event->value,
            'request_id' => $event->requestId,
            'ip_address' => $event->ipAddress,
            'user_agent' => $event->userAgent !== null ? mb_substr($event->userAgent, 0, 512) : null,
            'metadata' => $this->sanitize($event->metadata),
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
