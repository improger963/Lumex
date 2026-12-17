<?php

namespace App\Enums;

/**
 * Customer receivable lifecycle (Backend V8.2 §05). Operational status derived from
 * the recognised obligation vs. what has been settled by advance allocation. It is a
 * bookkeeping convenience — the authoritative balance always lives in the posted
 * journal, never here.
 */
enum ReceivableStatus: string
{
    case Open = 'open';
    case PartiallySettled = 'partially_settled';
    case Settled = 'settled';
    case Void = 'void';

    public function label(): string
    {
        $value = __('finance.receivable_statuses.'.$this->value);

        return str_contains($value, '.') ? $this->value : $value;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
