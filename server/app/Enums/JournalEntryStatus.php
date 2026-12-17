<?php

namespace App\Enums;

/**
 * Journal entry lifecycle (Backend V8 §09).
 *
 * `posted` entries are immutable: amounts and lines can never be rewritten —
 * corrections go through a compensating `reversed` + replacement pair (§09 / §32).
 * `draft` exists only for staged/preview flows (§59 dry-run) and is never a
 * source of truth for reports.
 */
enum JournalEntryStatus: string
{
    case Draft = 'draft';
    case Posted = 'posted';
    case Reversed = 'reversed';

    public function isPosted(): bool
    {
        return $this === self::Posted;
    }

    public function isTerminal(): bool
    {
        return $this === self::Reversed;
    }

    public function label(): string
    {
        return __('finance.entry_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
