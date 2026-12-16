<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponReservationStatus;
use App\Exceptions\ApiException;
use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\CouponReservation;
use App\Models\PriceQuote;
use App\Models\User;
use App\Services\Pricing\CouponValidator;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingTransaction;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;

/**
 * Reserve a coupon at the checkout boundary (Backend V5 §19).
 *
 * This is the ONLY place a hold is created — price previews and cart entry
 * never consume (§39). The whole read-validate-write runs inside a retried
 * transaction: the reservation row itself is re-read under lockForUpdate for
 * idempotent replay, limited-use coupons lock their definition row so two
 * concurrent checkouts cannot both pass the usage_limit check, and every
 * §18 eligibility rule is re-evaluated against the locked quote rather than
 * trusted from the client. Expired holds stop counting the moment they pass
 * their expires_at, so the sweep job is bookkeeping, not correctness.
 */
final class ReserveCoupon
{
    use RecordsPricingMutation;

    public function __construct(
        private readonly Request $request,
        private readonly PricingTransaction $tx,
        private readonly CouponValidator $validator,
    ) {}

    /**
     * @param  array{idempotencyKey: string}  $input
     * @return array{reservation: CouponReservation, replayed: bool}
     */
    public function handle(User $actor, Coupon $coupon, PriceQuote $quote, array $input): array
    {
        $key = (string) $input['idempotencyKey'];

        try {
            $result = $this->tx->run(function () use ($actor, $coupon, $quote, $key) {
                $existing = CouponReservation::query()
                    ->where('idempotency_key', $key)
                    ->lockForUpdate()
                    ->first();

                if ($existing !== null) {
                    if ((int) $existing->coupon_id !== (int) $coupon->id || (int) $existing->user_id !== (int) $actor->id) {
                        throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', __('promotions.errors.IDEMPOTENCY_CONFLICT'));
                    }

                    return ['reservation' => $existing, 'replayed' => true];
                }

                // Limited-use coupons serialize through the definition row (§19).
                if ($coupon->usage_limit !== null || $coupon->per_user_limit !== null) {
                    Coupon::query()->whereKey($coupon->id)->lockForUpdate()->firstOrFail();
                    $coupon->refresh();
                }

                $this->assertEligible($coupon, $quote, $actor);
                $this->assertCapacity($coupon, $quote, $actor);

                $ttl = (int) config('lumex.pricing.coupon_hold_ttl', 900);

                $reservation = CouponReservation::query()->create([
                    'coupon_id' => $coupon->id,
                    'user_id' => $actor->id,
                    'price_quote_id' => $quote->id,
                    'status' => CouponReservationStatus::Reserved,
                    'idempotency_key' => $key,
                    'reserved_at' => now(),
                    'expires_at' => now()->addSeconds($ttl),
                ]);

                return ['reservation' => $reservation, 'replayed' => false];
            });
        } catch (QueryException $e) {
            if ($this->tx->isDuplicateKey($e)) {
                // Lost an idempotency race: replay the winner's row.
                $existing = CouponReservation::query()->where('idempotency_key', $key)->firstOrFail();

                return ['reservation' => $existing, 'replayed' => true];
            }

            throw $e;
        }

        if (! $result['replayed']) {
            $this->emit(
                $this->request,
                AuditEvent::CouponReserved,
                'coupon.reserved',
                'coupon',
                (string) $coupon->id,
                [(string) $coupon->id],
                $actor,
                auditMeta: [
                    'reservation_id' => $result['reservation']->id,
                    'quote_id' => $quote->public_id,
                    'expires_at' => (string) $result['reservation']->expires_at,
                ],
            );
        }

        return $result;
    }

    /** Re-evaluate §18 rules against the locked quote, at the real clock. */
    private function assertEligible(Coupon $coupon, PriceQuote $quote, User $actor): void
    {
        $ctx = PricingContext::forUser($actor, $coupon->code);

        $verdict = $this->validator->validate($coupon->code, (int) $quote->subtotal_minor, $ctx);

        if (! $verdict['valid']) {
            throw new ApiException(422, 'COUPON_NOT_ELIGIBLE', __('promotions.errors.COUPON_NOT_ELIGIBLE'));
        }
    }

    /** Global + per-customer headroom, counted inside the lock. */
    private function assertCapacity(Coupon $coupon, PriceQuote $quote, User $actor): void
    {
        $now = now();

        $liveHolds = CouponReservation::query()
            ->where('coupon_id', $coupon->id)
            ->where('status', CouponReservationStatus::Reserved->value)
            ->where('expires_at', '>', $now)
            ->count();

        if ($coupon->usage_limit !== null
            && (int) $coupon->used_count + $liveHolds >= (int) $coupon->usage_limit) {
            throw new ApiException(409, 'COUPON_EXHAUSTED', __('promotions.errors.COUPON_EXHAUSTED'));
        }

        if ($coupon->per_user_limit !== null) {
            $mine = CouponRedemption::query()
                ->where('coupon_id', $coupon->id)
                ->where('user_id', $actor->id)
                ->count()
                + CouponReservation::query()
                    ->where('coupon_id', $coupon->id)
                    ->where('user_id', $actor->id)
                    ->where('status', CouponReservationStatus::Reserved->value)
                    ->where('expires_at', '>', $now)
                    ->count();

            if ($mine >= (int) $coupon->per_user_limit) {
                throw new ApiException(409, 'COUPON_USER_LIMIT', __('promotions.errors.COUPON_USER_LIMIT'));
            }
        }

        if ($coupon->first_order_only
            && CouponRedemption::query()->where('coupon_id', $coupon->id)->where('user_id', $actor->id)->exists()) {
            throw new ApiException(409, 'COUPON_FIRST_ORDER', __('promotions.errors.COUPON_FIRST_ORDER'));
        }

        // A reservation must belong to the quote it was priced against.
        if ((int) $quote->user_id !== (int) $actor->id) {
            throw new ApiException(422, 'QUOTE_MISMATCH', __('promotions.errors.QUOTE_MISMATCH'));
        }
    }
}
