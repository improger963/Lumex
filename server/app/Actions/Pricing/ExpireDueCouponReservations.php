<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponReservationStatus;
use App\Models\CouponReservation;
use App\Services\Pricing\PricingTransaction;
use Illuminate\Http\Request;

/**
 * Idempotent coupon-hold expiry sweep (Backend V5 §19).
 *
 * Correctness does NOT depend on this job — every eligibility check already
 * treats `reserved && expires_at <= now` as lapsed (CouponReservation::
 * effectiveStatus). The sweep only materialises the `expired` status so admin
 * screens and reports read cleanly, re-checking each row under its lock so a
 * concurrent consume/release always wins. Batched like the V4 reservation
 * sweep; returns counters for the job log.
 */
final class ExpireDueCouponReservations
{
    use RecordsPricingMutation;

    public function __construct(
        private readonly Request $request,
        private readonly PricingTransaction $tx,
    ) {}

    /** @return array{expired: int, skipped: int} */
    public function handle(): array
    {
        $batch = (int) config('lumex.pricing.coupon_expiry_batch', 500);
        $now = now();

        $due = CouponReservation::query()
            ->where('status', CouponReservationStatus::Reserved->value)
            ->where('expires_at', '<=', $now)
            ->orderBy('id')
            ->limit($batch)
            ->get();

        $expired = 0;
        $skipped = 0;

        foreach ($due as $reservation) {
            $changed = $this->tx->run(function () use ($reservation): bool {
                // Re-check under the row lock: it may have settled meanwhile.
                $fresh = CouponReservation::query()
                    ->whereKey($reservation->id)
                    ->lockForUpdate()
                    ->first();

                if ($fresh === null
                    || $fresh->status !== CouponReservationStatus::Reserved
                    || $fresh->expires_at > now()) {
                    return false;
                }

                $fresh->forceFill([
                    'status' => CouponReservationStatus::Expired,
                    'released_at' => now(),
                    'release_reason' => 'hold_expired',
                ])->save();

                return true;
            });

            $changed ? $expired++ : $skipped++;
        }

        if ($expired > 0) {
            $this->emit(
                $this->request,
                AuditEvent::CouponExpired,
                'coupon.expired',
                'coupon',
                null,
                [],
                null,
                hint: ['count' => $expired],
                auditMeta: ['count' => $expired],
            );
        }

        return ['expired' => $expired, 'skipped' => $skipped];
    }
}
