<?php

namespace App\Enums;

/**
 * V7 Payment intent lifecycle (§12/§13) — states stored in payment_intents.status.
 * Matches the schema contract: created|authorized|captured|failed|cancelled|expired.
 * Partial collection is tracked via collected_minor counters, not a separate state.
 * Explicit transitions only; a terminal intent never reopens (§13).
 */
enum PaymentIntentStatus: string
{
    case Created = 'created';
    case Authorized = 'authorized';
    case Captured = 'captured';
    case Failed = 'failed';
    case Cancelled = 'cancelled';
    case Expired = 'expired';

    public function isSettled(): bool
    {
        return $this === self::Captured;
    }

    public function isTerminal(): bool
    {
        return in_array($this, [self::Captured, self::Failed, self::Cancelled, self::Expired], true);
    }

    public function canTransitionTo(self $target): bool
    {
        return match ($this) {
            self::Created => in_array($target, [self::Authorized, self::Captured, self::Failed, self::Cancelled, self::Expired], true),
            self::Authorized => in_array($target, [self::Captured, self::Failed, self::Cancelled, self::Expired], true),
            self::Captured, self::Failed, self::Cancelled, self::Expired => false,
        };
    }

    public function label(): string
    {
        return __('payments.intent_statuses.'.$this->value);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
