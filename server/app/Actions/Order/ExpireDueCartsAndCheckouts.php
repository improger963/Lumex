<?php

namespace App\Actions\Order;

use App\Enums\CartStatus;
use App\Enums\CheckoutStatus;
use App\Models\Cart;
use App\Models\CheckoutSession;
use Illuminate\Support\Carbon;

/**
 * Idempotent cart + checkout expiry sweep (Backend V6 §04/§11 bookkeeping).
 *
 * Correctness never depends on this job: CartEngine::resolve only restores LIVE
 * carts and CheckoutEngine::assertLive already refuses lapsed sessions (lazy
 * 410 CHECKOUT_EXPIRED). Nothing lapsing here holds resources — carts never
 * reserve stock (§08) and unplaced sessions own no reservations (§24) — so the
 * sweep only materialises the terminal statuses for admin screens and reports.
 * Set-based updates make overlapping or retried runs harmless.
 */
final class ExpireDueCartsAndCheckouts
{
    /** @return array{carts: int, checkouts: int} */
    public function handle(): array
    {
        $now = Carbon::now();

        $checkouts = CheckoutSession::query()
            ->whereIn('status', [
                CheckoutStatus::Open->value,
                CheckoutStatus::Quoted->value,
                CheckoutStatus::AwaitingConfirmation->value,
            ])
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', $now)
            ->update(['status' => CheckoutStatus::Expired->value, 'updated_at' => $now]);

        $carts = Cart::query()
            ->where('status', CartStatus::Active->value)
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', $now)
            ->update(['status' => CartStatus::Expired->value, 'updated_at' => $now]);

        return ['carts' => $carts, 'checkouts' => $checkouts];
    }
}
