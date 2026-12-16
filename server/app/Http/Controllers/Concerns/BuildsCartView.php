<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Cart;
use App\Models\User;
use App\Services\Cart\CartEngine;

/**
 * Assembles the authoritative cart view payload the CartResource renders:
 * {cart, quote, lines, issues, availability}. The quotation is always the live
 * PricingEngine result (§09) — the controller never recomputes or trusts a
 * client total. Shared by the cart and checkout controllers so both surface the
 * identical, single source of truth.
 */
trait BuildsCartView
{
    /** @return array<string,mixed> */
    protected function buildCartView(CartEngine $engine, Cart $cart, ?User $user): array
    {
        $result = $engine->quote($cart, $user);

        return [
            'cart' => $cart,
            'quote' => $result['quote'],
            'lines' => $result['lines'],
            'issues' => $result['issues'],
            'availability' => $engine->availabilityFor($cart),
        ];
    }
}
