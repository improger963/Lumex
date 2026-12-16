<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponReservationStatus;
use App\Exceptions\ApiException;
use App\Models\Coupon;
use App\Models\CouponReservation;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Retire a coupon (Backend V5 §18).
 *
 * Soft delete only: redemption history stays queryable and the normalized
 * code stays reserved (UpsertCoupon checks withTrashed), so a re-created
 * campaign can never inherit old customer usage. Live checkout holds block
 * retirement — release or let them expire first, otherwise V6 consumption
 * would race a vanished definition.
 */
final class DeleteCoupon
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    public function handle(User $actor, Coupon $coupon, mixed $expectedVersion = null): Coupon
    {
        $this->guardVersion((int) $coupon->version, $expectedVersion);

        $liveHolds = DB::transaction(function () use ($coupon): int {
            // Lock the definition row so a concurrent reserve cannot slip a new
            // hold between the check and the soft delete.
            Coupon::query()->whereKey($coupon->id)->lockForUpdate()->first();

            return CouponReservation::query()
                ->where('coupon_id', $coupon->id)
                ->where('status', CouponReservationStatus::Reserved->value)
                ->where('expires_at', '>', now())
                ->count();
        });

        if ($liveHolds > 0) {
            throw new ApiException(409, 'COUPON_IN_USE', __('promotions.errors.COUPON_IN_USE'));
        }

        $coupon->delete();

        $this->emit(
            $this->request,
            AuditEvent::CouponDeleted,
            'coupon.deleted',
            'coupon',
            (string) $coupon->id,
            [(string) $coupon->id],
            $actor,
            auditMeta: ['code' => $coupon->code],
            version: (int) $coupon->version,
        );

        return $coupon;
    }
}
