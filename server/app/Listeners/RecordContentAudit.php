<?php

namespace App\Listeners;

use App\Events\ContentEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a ContentEvent into an append-only audit_logs row (V9 §1, §16).
 *
 * Synchronous dispatch (no queue) so the trail exists even when Redis is down,
 * mirroring RecordCatalogAudit. Content edits are worth a full trail: a
 * published document is customer-facing, and the diff summary recorded here is
 * what an editor sees in the version history after the row itself has moved on.
 *
 * `before`/`after` payloads are NOT copied into the audit row -- they can be
 * hundreds of kilobytes and are already retained in content_records.history.
 * Only the identity of the change plus its summary is stored.
 */
final class RecordContentAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
    ];

    public function handle(ContentEvent $event): void
    {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
            'target_user_id' => null,
            'target_type' => $event->targetType,
            'target_id' => $event->targetId,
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
