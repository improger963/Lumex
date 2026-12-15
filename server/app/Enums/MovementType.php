<?php

namespace App\Enums;

/**
 * Inventory movement types (Backend V4 §08).
 *
 * The ledger distinguishes PHYSICAL movements (they change on_hand) from
 * RESERVATION movements (they only move the reserved column) — see
 * MovementType::isPhysical(). Compensation never rewrites a row: a mistake is
 * corrected by issuing the inverse movement (§08).
 */
enum MovementType: string
{
    case Opening = 'opening';                       // first authoritative balance (§11 / §27)
    case GoodsReceipt = 'goods_receipt';            // accepted PO goods (§17)
    case StockIssue = 'stock_issue';                // physical issue out (fulfilment, internal use)
    case AdjustmentIn = 'adjustment_in';            // positive adjustment (§11)
    case AdjustmentOut = 'adjustment_out';          // negative adjustment (§11)
    case TransferDispatch = 'transfer_dispatch';    // leaves source warehouse (§12)
    case TransferReceipt = 'transfer_receipt';      // arrives at destination (§12)
    case CustomerReturn = 'customer_return';        // goods back from a customer
    case SupplierReturn = 'supplier_return';        // goods back to a supplier (§18)
    case ReservationCreated = 'reservation_created';   // reservation-only (§10)
    case ReservationReleased = 'reservation_released'; // reservation-only
    case ReservationConsumed = 'reservation_consumed'; // reservation → physical issue

    public function isPhysical(): bool
    {
        // Only hold/release fence reserved units; consumption leaves the shelf.
        return ! in_array($this, [
            self::ReservationCreated,
            self::ReservationReleased,
        ], true);
    }

    /** Localized label (en/ru/hy parity through lang/inventory.php). */
    public function label(): string
    {
        return __('inventory.movement_types.'.$this->value);
    }

    /** The movement a reversal of this type produces (§09). */
    public function compensatingType(): self
    {
        return match ($this) {
            self::Opening, self::GoodsReceipt, self::CustomerReturn, self::AdjustmentIn, self::TransferReceipt => self::AdjustmentOut,
            self::StockIssue, self::SupplierReturn, self::AdjustmentOut, self::TransferDispatch => self::AdjustmentIn,
            default => $this,
        };
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
