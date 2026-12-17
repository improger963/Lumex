<?php

namespace App\Enums;

/**
 * Financial period lifecycle (Backend V8 §34).
 *
 * Only `open` periods accept new postings. `closing` is a transitional review
 * state that still permits an authorized late-adjustment policy (§34) but is
 * reported distinctly; `closed` rejects postings — late events must be routed to
 * the next open period through an approved adjustment. Transitions are audited.
 */
enum FinancialPeriodStatus: string
{
    case Open = 'open';
    case Closing = 'closing';
    case Closed = 'closed';

    public function acceptsPostings(): bool
    {
        return $this === self::Open;
    }

    public function canTransitionTo(self $target): bool
    {
        return match ([$this, $target]) {
            [self::Open, self::Closing],
            [self::Open, self::Closed],
            [self::Closing, self::Closed],
            [self::Closed, self::Open] => true, // authorized reopening (§34)
            default => $this === $target,
        };
    }

    public function label(): string
    {
        return __('finance.period_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
