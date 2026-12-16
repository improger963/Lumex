<?php

namespace App\Enums;

/**
 * Why a price quote was computed (Backend V5 §22 / §26 / §39).
 *
 * Preview and Cart quotes are pure read-through snapshots — they never lock
 * stock or consume coupons. Only Checkout quotes are allowed to pair with
 * coupon reservations, and even that stays a V6 boundary (§39). Admin price
 * preview uses Preview with an authenticated creator (§26, no side effects).
 */
enum PriceQuotePurpose: string
{
    case Preview = 'preview';
    case Cart = 'cart';
    case Checkout = 'checkout';

    /** Only checkout quotes may interact with reservations (§19). */
    public function mayReserve(): bool
    {
        return $this === self::Checkout;
    }

    public function label(): string
    {
        return __('pricing.quote_purposes.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
