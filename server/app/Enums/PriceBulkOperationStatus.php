<?php

namespace App\Enums;

/**
 * Bulk price operation lifecycle (Backend V5 §30).
 *
 * Preview → confirm is mandatory: a Previewed operation applies nothing, a
 * Confirmed operation is picked up idempotently (idempotency_key replay), and
 * per-item re-validation at apply time skips anything that moved since the
 * preview. Cancelled is only reachable before confirmation.
 */
enum PriceBulkOperationStatus: string
{
    case Previewed = 'previewed';
    case Confirmed = 'confirmed';
    case Processing = 'processing';
    case Completed = 'completed';
    case Failed = 'failed';
    case Cancelled = 'cancelled';

    public function canConfirm(): bool
    {
        return $this === self::Previewed;
    }

    public function canCancel(): bool
    {
        return $this === self::Previewed;
    }

    public function isTerminal(): bool
    {
        return in_array($this, [self::Completed, self::Failed, self::Cancelled], true);
    }

    public function label(): string
    {
        return __('pricing.bulk_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
