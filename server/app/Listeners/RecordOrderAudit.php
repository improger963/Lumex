<?php

namespace App\Listeners;

use App\Events\OrderEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns an OrderEvent into an append-only audit_logs row (Backend V6 §37).
 *
 * Same synchronous contract as RecordPricingAudit — the trail must survive Redis
 * being down. Order metadata is the most sensitive in the platform (customer
 * identity, addresses, coupon bodies, payment data), so Actions pass only ids /
 * status tokens and this listener strips any leaked secret defensively.
 */
final class RecordOrderAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'guest_access_token', 'card', 'cvv', 'pan', 'cost', 'cost_minor', 'cost_price',
        'address_line', 'recipient_name', 'phone', 'email',
    ];

    public function handle(OrderEvent $event): void
    {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
            'target_user_id' => $event->customerUserId,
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
