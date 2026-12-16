<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponReservationStatus;
use App\Exceptions\ApiException;
use App\Models\CouponReservation;
use App\Models\User;
use App\Services\Pricing\PricingTransaction;
use Illuminate\Http\Request;

/**
 * Release a reserved coupon hold (Backend V5 §19).
 *
 * Explicit releases (cancelled checkout, superseded quote) flip the hold to
 * `released` under a row lock; consumed holds are refused because the
 * redemption ledger is immutable — a refund corrects upstream, never here.
 * Replaying a release is a no-op. No counter rollback is needed: used_count
 * only ever increments on consumption, and live holds stop counting against
 * the limits the moment they leave the `reserved` state.
 */
final class ReleaseCoupon
{
    use RecordsPricingMutation;

    private const REASONS = ['checkout_cancelled', 'quote_expired', 'admin'];

    public function __construct(
        private readonly Request $request,
        private readonly PricingTransaction $tx,
    ) {}

    public function handle(User $actor, CouponReservation $reservation, string $reason = 'admin'): CouponReservation
    {
        if (! in_array($reason, self::REASONS, true)) {
            throw new ApiException(422, 'REASON_INVALID', __('promotions.errors.REASON_INVALID'));
        }

        $result = $this->tx->run(function () use ($reservation, $reason) {
            $held = CouponReservation::query()
                ->whereKey($reservation->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($held->status === CouponReservationStatus::Consumed) {
                throw new ApiException(422, 'COUPON_ALREADY_CONSUMED', __('promotions.errors.COUPON_ALREADY_CONSUMED'));
            }

            if ($held->status !== CouponReservationStatus::Reserved) {
                return ['reservation' => $held, 'changed' => false];
            }

            $held->forceFill([
                'status' => CouponReservationStatus::Released,
                'released_at' => now(),
                'release_reason' => $reason,
            ])->save();

            return ['reservation' => $held, 'changed' => true];
        });

        if ($result['changed']) {
            $this->emit(
                $this->request,
                AuditEvent::CouponReleased,
                'coupon.released',
                'coupon',
                (string) $result['reservation']->coupon_id,
                [(string) $result['reservation']->coupon_id],
                $actor,
                auditMeta: ['reservation_id' => $result['reservation']->id, 'reason' => $reason],
            );
        }

        return $result['reservation'];
    }
}
