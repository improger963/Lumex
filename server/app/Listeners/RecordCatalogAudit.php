<?php

namespace App\Listeners;

use App\Events\CatalogEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a CatalogEvent into an append-only audit_logs row (V3 §15 / §16).
 *
 * Synchronous dispatch (no queue) so the trail exists even when Redis is down,
 * mirroring RecordAuditEvent. Actions supply already-safe metadata; the
 * secret-key redaction is a defensive second layer. Catalog cost prices never
 * ride in `auditMeta` — Actions must not include them.
 */
final class RecordCatalogAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'cost_price', 'cost_price_minor', 'costPrice',
    ];

    public function handle(CatalogEvent $event): void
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
