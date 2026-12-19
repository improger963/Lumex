<?php

namespace App\Services\Returns;

use App\Models\OrderItem;

/**
 * Audit F24 — the ONE refund-snapshot allocator shared by ReturnEngine
 * (calculateRefund) and RefundEngine (buildAllocations).
 *
 * Snapshot semantics (frozen at PlaceOrder, immutable afterwards):
 *  - unit_applied_minor ALREADY reflects the per-line discount, so the refund
 *    unit share is simply unit_applied × qty — subtracting line_discount_minor
 *    again double-counted the discount and under-refunded every discounted line.
 *  - cart_allocation_minor is the pre-tax cart-discount share deducted from the
 *    line, so it is subtracted proportionally.
 *  - tax_alloc_minor is the proportional tax share and is ADDED (the customer
 *    paid tax on the returned units).
 *  - The cap is the TAX-INCLUSIVE paid line (line_total + tax_alloc): capping at
 *    the pre-tax line total silently stripped the tax share from the refund.
 *
 * Proportional rounding is stable: a fully returned line reproduces its exact
 * paid line total. Current prices are never consulted (§32/§38).
 */
final class RefundAllocator
{
    /**
     * Refundable amount (minor units) for `qty` units of an order line.
     */
    public static function forLine(OrderItem $orderItem, float $qty): int
    {
        if ($qty <= 0) {
            return 0;
        }

        $orderedQty = max((float) $orderItem->quantity, 0.001);
        $ratio = min($qty / $orderedQty, 1.0);

        // unit_applied already carries the line discount — never subtract it twice.
        $unitShare = (int) round((int) $orderItem->unit_applied_minor * $qty);
        $cartShare = (int) round((int) $orderItem->cart_allocation_minor * $ratio);
        $taxShare = (int) round((int) $orderItem->tax_alloc_minor * $ratio);

        $lineRefund = $unitShare - $cartShare + $taxShare;

        // The customer paid line_total + tax; that is the hard per-line ceiling.
        $paidLine = (int) $orderItem->line_total_minor + (int) $orderItem->tax_alloc_minor;

        return max(0, min($lineRefund, $paidLine));
    }

    /**
     * Proportional share breakdown for the allocation snapshot (§38). Mirrors
     * {@see self::forLine} exactly so the breakdown always sums to the refund.
     *
     * @return array{unit_share_minor: int, cart_share_minor: int, tax_share_minor: int, line_refund_minor: int}
     */
    public static function breakdown(OrderItem $orderItem, float $qty): array
    {
        $orderedQty = max((float) $orderItem->quantity, 0.001);
        $ratio = min($qty / $orderedQty, 1.0);

        return [
            'unit_share_minor' => (int) round((int) $orderItem->unit_applied_minor * $qty),
            'cart_share_minor' => (int) round((int) $orderItem->cart_allocation_minor * $ratio),
            'tax_share_minor' => (int) round((int) $orderItem->tax_alloc_minor * $ratio),
            'line_refund_minor' => self::forLine($orderItem, $qty),
        ];
    }
}
