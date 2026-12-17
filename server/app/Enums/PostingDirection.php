<?php

namespace App\Enums;

/**
 * Journal line direction (Backend V8 §09).
 *
 * Amounts are always stored positive; the direction column carries the sign so a
 * line can never be ambiguous. A posted entry balances only when the sum of
 * debit amounts equals the sum of credit amounts (§09 / §60).
 */
enum PostingDirection: string
{
    case Debit = 'debit';
    case Credit = 'credit';

    public function opposite(): self
    {
        return $this === self::Debit ? self::Credit : self::Debit;
    }

    public function label(): string
    {
        return __('finance.directions.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
