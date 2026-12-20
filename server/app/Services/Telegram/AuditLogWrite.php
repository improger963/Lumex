<?php

namespace App\Services\Telegram;

use App\Enums\AuditEvent;
use App\Http\Middleware\AssignRequestId;
use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * Audit writer for the Telegram subsystem (Telegram Business Notification
 * Center §4/§5).
 *
 * Every state change that decides WHO receives notifications — a code issued,
 * a binding linked or revoked, preferences edited, the runtime settings
 * flipped — produces one audit row, because "why did nobody get that alert"
 * must be answerable from the ledger. The row shape matches the audit rows the
 * rest of the platform writes (same columns, same request/IP capture), so the
 * admin audit screen filters and renders them without special cases.
 */
final class AuditLogWrite
{
    /**
     * @param  array<string, mixed>  $metadata
     */
    public static function write(
        AuditEvent $event,
        ?User $actor,
        string $targetType,
        string $targetId,
        array $metadata = [],
        ?int $targetUserId = null,
    ): void {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $actor?->id,
            'actor_email' => $actor?->email,
            'target_user_id' => $targetUserId,
            'target_type' => $targetType,
            'target_id' => $targetId,
            'event' => $event->value,
            'request_id' => self::string(request()?->attributes->get(AssignRequestId::ATTRIBUTE)),
            'ip_address' => self::string(request()?->ip()),
            'user_agent' => ($ua = request()?->userAgent()) !== null ? mb_substr($ua, 0, 512) : null,
            'metadata' => $metadata,
        ]);
    }

    /** @param  array<string, mixed>  $metadata */
    public static function telegram(AuditEvent $event, string $targetId, ?User $actor, array $metadata = []): void
    {
        self::write($event, $actor, 'telegram', $targetId, $metadata);
    }

    private static function string(mixed $value): ?string
    {
        return is_string($value) && $value !== '' ? $value : null;
    }
}
