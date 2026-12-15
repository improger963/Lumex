<?php

namespace App\Events;

use App\Enums\AuditEvent;
use App\Models\User;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Identity audit event (identity §16).
 *
 * Every authentication or account mutation dispatches exactly one of these.
 * The RecordAuditEvent listener converts it into an `audit_logs` row with
 * the actor, target, request id and (already-redacted) metadata.
 *
 * Metadata MUST NOT contain passwords, tokens, cookies or other secrets.
 * Actions are responsible for that; the LogRedactor only guards log lines.
 */
final class IdentityEvent
{
    use Dispatchable;
    use SerializesModels;

    /**
     * @param  array<string, mixed>  $metadata
     */
    public function __construct(
        public readonly AuditEvent $event,
        public readonly ?User $actor = null,
        public readonly ?User $target = null,
        public readonly array $metadata = [],
        public readonly ?string $requestId = null,
        public readonly ?string $ipAddress = null,
        public readonly ?string $userAgent = null,
    ) {}
}
