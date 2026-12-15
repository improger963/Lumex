<?php

namespace App\Enums;

/**
 * Supplier return states (Backend V4 §18 — inventory side only).
 *
 * Financial settlement (credits, payments) is out of scope until the finance
 * phase; a cancelled return is neutralized through compensating movements.
 */
enum SupplierReturnStatus: string
{
    case Issued = 'issued';
    case Cancelled = 'cancelled';

    public function label(): string
    {
        return __('procurement.supplier_return_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
