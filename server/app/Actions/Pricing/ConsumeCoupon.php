<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponReservationStatus;
use App\Exceptions\ApiException;
use App\Models\CouponRedemption;
use App\Models\CouponReservation;
use App\Models\User;
use App\Services\Pricing\PricingTransaction;
use Illuminate\Http\Request;

/**
 * Consume a reserved coupon (Backend V5 §19) — the V6 checkout hook.
 *
 * Flips one reserved hold to consumed inside a retried transaction and, in
 * the SAME transaction, writes the immutable redemption row and bumps the
 * global counter through a guarded UPDATE (`used_count < usage_limit` in the
 * WHERE clause), so concurrent consumptions can never overshoot the cap even
 * across application instances. Replays are no-ops: the reservation row is
 * locked first and an already-consumed hold returns its original redemption.
 * V5 exposes this boundary only to authorized service callers — no public
 * order placement exists until V6 (§39).
 */
final class ConsumeCoupon
{
    use RecordsPricingMutation;

    public function __construct(
        private readonly Request $request,
        private readonly PricingTransaction $tx,
    ) {}

    /**
     * @return array{redemption: CouponRedemption, replayed: bool}
     */
    public function handle(User $actor, CouponReservation $reservation): array
    {
        return $this->tx->run(function () use ($actor, $reservation) {
            $held = CouponReservation::query()
                ->whereKey($reservation->id)
                ->lockForUpdate()
                ->firstOrFail();

            $coupon = $held->coupon()->firstOrFail();

            if ($held->status === CouponReservationStatus::Consumed) {
                $redemption = CouponRedemption::query()
                    ->where('reservation_id', $held->id)
                    ->firstOrFail();

                return ['redemption' => $redemption, 'replayed' => true];
            }

            if ($held->effectiveStatus() !== CouponReservationStatus::Reserved) {
                throw new ApiException(410, 'COUPON_HOLD_LAPSED', __('promotions.errors.COUPON_HOLD_LAPSED'));
            }

            // Guarded increment: the WHERE clause is the last-line race defence.
            $bumped = $coupon->newQueryWithoutScopes()
                ->whereKey($coupon->id)
                ->when($coupon->usage_limit !== null, fn ($q) => $q->where('used_count', '<', $coupon->usage_limit))
                ->update([
                    'used_count' => $coupon->newQueryWithoutScopes()
                        ->getConnection()
                        ->raw('used_count + 1'),
                    'updated_at' => now(),
                ]);

            if ($bumped === 0) {
                throw new ApiException(409, 'COUPON_EXHAUSTED', __('promotions.errors.COUPON_EXHAUSTED'));
            }

            // Observed benefit: what the priced quote actually took off, clamped
            // to the subtotal. Promotion-delegated coupons record 0 here — the
            // benefit belongs to the promotion's usage ledger, not this row.
            $quote = $held->quote;
            $discount = $coupon->benefit_type?->isDelegated() || $quote === null
                ? 0
                : min(max(0, (int) $quote->discount_minor), (int) $quote->subtotal_minor);

            $redemption = CouponRedemption::query()->create([
                'coupon_id' => $coupon->id,
                'user_id' => $actor->id,
                'subject_type' => 'quote',
                'subject_id' => $held->price_quote_id,
                'reservation_id' => $held->id,
                'discount_minor' => $discount,
                'idempotency_key' => 'reservation:'.$held->id,
                'redeemed_at' => now(),
            ]);

            $held->forceFill([
                'status' => CouponReservationStatus::Consumed,
                'consumed_at' => now(),
            ])->save();

            return ['redemption' => $redemption, 'replayed' => false];
        });
    }

    /** Audit/broadcast helper used by the checkout caller once V6 wires it. */
    protected function emitConsumed(User $actor, CouponReservation $reservation): void
    {
        $this->emit(
            $this->request,
            AuditEvent::CouponConsumed,
            'coupon.consumed',
            'coupon',
            (string) $reservation->coupon_id,
            [(string) $reservation->coupon_id],
            $actor,
            auditMeta: ['reservation_id' => $reservation->id],
        );
    }
}
