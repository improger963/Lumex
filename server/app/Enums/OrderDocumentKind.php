<?php

namespace App\Enums;

/** Order documents (§34). None is a fiscal invoice in V6. */
enum OrderDocumentKind: string
{
    case Confirmation = 'confirmation';
    case Summary = 'summary';
    case Packing = 'packing';
    case PickList = 'picklist';

    /** Customer-facing kinds may be exposed with ownership; the rest are internal. */
    public function isCustomerFacing(): bool
    {
        return in_array($this, [self::Confirmation, self::Summary], true);
    }

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
