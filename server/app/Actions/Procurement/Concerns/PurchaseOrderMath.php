<?php

namespace App\Actions\Procurement\Concerns;

use App\Exceptions\ApiException;
use App\Support\Qty;

/**
 * Exact minor-unit money math for purchase orders (V4 §16).
 *
 * Every line total is qty × unit_price − discount, rounded half-up to integer
 * minor units with bcmath — never floating point. Header totals are pure sums
 * of the frozen line totals plus optional shipping; taxes stay their own
 * confidential line of the document (§16). No payments are computed here.
 */
trait PurchaseOrderMath
{
    /** @param array{qty: string, unitPriceMinor: int, discountMinor?: int} $line */
    private function lineTotalMinor(array $line): int
    {
        $gross = Qty::add(Qty::mul($line['qty'], (string) $line['unitPriceMinor']), '0.5');

        return max(0, (int) $gross - (int) ($line['discountMinor'] ?? 0));
    }

    /**
     * @param  list<array{qty: string, unitPriceMinor: int, discountMinor?: int}>  $lines
     * @param  array{discountMinor?: int, taxMinor?: int, shippingMinor?: int}  $header
     * @return array{subtotal_minor: int, discount_minor: int, tax_minor: int, shipping_minor: int, total_minor: int}
     */
    private function documentTotals(array $lines, array $header = []): array
    {
        $subtotal = 0;
        $lineDiscounts = 0;
        foreach ($lines as $line) {
            $gross = (int) Qty::add(Qty::mul($line['qty'], (string) $line['unitPriceMinor']), '0.5');
            $subtotal += $gross;
            $lineDiscounts += (int) ($line['discountMinor'] ?? 0);
        }

        $discount = $lineDiscounts + (int) ($header['discountMinor'] ?? 0);
        $tax = (int) ($header['taxMinor'] ?? 0);
        $shipping = (int) ($header['shippingMinor'] ?? 0);

        if ($discount > $subtotal) {
            throw new ApiException(422, 'DISCOUNT_OVER_SUBTOTAL', __('procurement.errors.DISCOUNT_OVER_SUBTOTAL'));
        }

        $total = $subtotal - $discount + $tax + $shipping;
        if ($total < 0) {
            throw new ApiException(422, 'NEGATIVE_TOTAL', __('procurement.errors.NEGATIVE_TOTAL'));
        }

        return [
            'subtotal_minor' => $subtotal,
            'discount_minor' => $discount,
            'tax_minor' => $tax,
            'shipping_minor' => $shipping,
            'total_minor' => $total,
        ];
    }
}
