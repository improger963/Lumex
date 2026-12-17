<?php

namespace App\Listeners;

use App\Events\FinanceEvent;
use App\Models\AuditLog;
use Illuminate\Support\Carbon;

/**
 * Turns a FinanceEvent into an append-only audit_logs row (Backend V8 §66).
 *
 * Same synchronous contract as RecordCommerceAudit — the compliance trail must
 * survive Redis being down. Financial postings are sensitive: the listener
 * strips any leaked secret (credentials, bank material, customer PII) before the
 * row is written, keeping only ids, stable codes and integer amounts.
 */
final class RecordFinanceAudit
{
    private const SECRET_KEYS = [
        'password', 'token', 'csrf', 'session', 'cookie', 'authorization',
        'card', 'cvv', 'pan', 'bank_reference', 'account_number', 'iban',
        'file_path', 'file_disk', 'provider_metadata', 'raw_response',
        'email', 'phone', 'recipient_name', 'address_line',
    ];

    public function handle(FinanceEvent $event): void
    {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $event->actor?->id,
            'actor_email' => $event->actor?->email,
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
