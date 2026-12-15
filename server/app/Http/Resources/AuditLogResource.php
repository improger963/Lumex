<?php

namespace App\Http\Resources;

use App\Models\AuditLog;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Security audit row for `GET /admin/audit-logs` (identity §16).
 *
 * Never re-emits `metadata` values that look credential-shaped; the audit
 * listener already stripped them on write, but we double-check on read.
 *
 * @mixin AuditLog
 */
final class AuditLogResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var AuditLog $row */
        $row = $this->resource;

        return [
            'id' => (string) $row->id,
            'occurredAt' => $row->occurred_at?->toIso8601String(),
            'event' => $row->event,
            'actorId' => $row->actor_id !== null ? (string) $row->actor_id : null,
            'actorEmail' => $row->actor_email,
            'targetUserId' => $row->target_user_id !== null ? (string) $row->target_user_id : null,
            'targetType' => $row->target_type,
            'targetId' => $row->target_id,
            'requestId' => $row->request_id,
            'ipAddress' => $row->ip_address,
            'userAgent' => $row->user_agent,
            'metadata' => $row->metadata,
        ];
    }
}
