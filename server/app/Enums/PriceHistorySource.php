<?php

namespace App\Enums;

/**
 * Provenance of an append-only price_history row (Backend V5 §25 / §30 / §31).
 *
 * Every write path to prices — single admin edit, bulk operation, price-list
 * edit, CSV/JSON import, authorized API — records its source so the history
 * answers "why did this price change", never just "that it changed". No path
 * may claim a "previous price" without a history row (§25).
 */
enum PriceHistorySource: string
{
    case Manual = 'manual';
    case Bulk = 'bulk';
    case Import = 'import';
    case PriceList = 'price_list';
    case Api = 'api';

    public function label(): string
    {
        return __('pricing.history_sources.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
