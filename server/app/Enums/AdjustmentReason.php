<?php

namespace App\Enums;

/**
 * Authorized stock adjustment reasons (Backend V4 §11).
 *
 * Every adjustment must carry one of these machine tokens plus a free-text
 * note; sensitive kinds (damage, loss) additionally ride in the audit log.
 * Arbitrary balance edits are structurally impossible — adjustments are the
 * only manual write path into the ledger besides receipts/transfers/returns.
 */
enum AdjustmentReason: string
{
    case Opening = 'opening';           // first-time balance for a sellable + warehouse
    case Damaged = 'damaged';           // physically damaged, written off
    case Lost = 'lost';                 // missing stock
    case Correction = 'correction';     // ledger/data correction
    case Restock = 'restock';           // returned to sellable shelf after check
    case Count = 'count';               // applied by an approved inventory count (§13)
    case Other = 'other';               // requires an explicit note

    /** Reasons that must never release/absorb reserved units silently (§11). */
    public function touchesReservations(): bool
    {
        return false;
    }

    public function label(): string
    {
        return __('inventory.adjustment_reasons.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
