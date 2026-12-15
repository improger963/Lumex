<?php

namespace App\Enums;

/**
 * Goods receipt states (Backend V4 §17).
 *
 * A receipt posts atomically with its inventory movements; cancelling one
 * never deletes history — the engine issues compensating movements instead.
 */
enum GoodsReceiptStatus: string
{
    case Posted = 'posted';
    case Cancelled = 'cancelled';

    public function label(): string
    {
        return __('procurement.receipt_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
