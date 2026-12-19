<?php

namespace App\Listeners;

use App\Events\EngagementEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns an EngagementEvent into an append-only audit_logs row.
 *
 * These records are the reason a shopper's message exists in the first place: a
 * callback request carries a phone number, a newsletter row is proof of consent,
 * and a settings write changes what every future order is charged. Each therefore
 * trails individually and names the acting staff member when one made the change.
 *
 * Free text (review comments, callback messages) is deliberately NOT copied into
 * metadata — the domain row is itself the evidence, and duplicating customer text
 * into the audit log would widen the surface that has to be protected. Contact
 * details are stripped here as a second layer on top of LogRedactor.
 */
final class RecordEngagementAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'comment', 'message', 'note', 'phone', 'email', 'contact',
    ];

    public function handle(EngagementEvent $event): void
    {
        if ($event->audit === null) {
            return;
        }

        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
            'target_user_id' => null,
            'target_type' => $event->targetType,
            'target_id' => $event->targetId ?? ($event->entityIds[0] ?? null),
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
