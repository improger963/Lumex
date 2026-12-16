<?php

namespace App\Listeners;

use App\Events\PricingEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a PricingEvent into an append-only audit_logs row (Backend V5 §32).
 *
 * Same synchronous contract as RecordCatalogAudit — the trail must exist even
 * when Redis is down. Pricing metadata is more sensitive than catalog data:
 * cost columns are stripped defensively and the coupon/price-list bodies are
 * expected to be supplied as ids/refs by the Actions, never as full rows.
 */
final class RecordPricingAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'cost_price', 'cost_price_minor', 'costPrice',
    ];

    public function handle(PricingEvent $event): void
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
