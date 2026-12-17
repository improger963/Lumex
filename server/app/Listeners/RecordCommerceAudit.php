<?php

namespace App\Listeners;

use App\Events\CommerceEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a CommerceEvent into an append-only audit_logs row (Backend V7 §14).
 *
 * Same synchronous contract as RecordOrderAudit — the trail must survive Redis
 * being down. Payment/RMA metadata is highly sensitive (bank references,
 * evidence files, card data), so Actions pass only ids / status tokens and
 * this listener strips any leaked secret defensively.
 */
final class RecordCommerceAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'guest_access_token', 'card', 'cvv', 'pan', 'cost', 'cost_minor', 'cost_price',
        'address_line', 'recipient_name', 'phone', 'email',
        'bank_reference', 'file_path', 'file_disk', 'provider_metadata', 'raw_response',
    ];

    public function handle(CommerceEvent $event): void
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
