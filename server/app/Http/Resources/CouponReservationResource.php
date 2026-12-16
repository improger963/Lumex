<?php

namespace App\Http\Resources;

use App\Models\CouponReservation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Coupon reservation projection (Backend V5 §19).
 *
 * The redemption-boundary receipt returned by reserve/consume/release. It
 * exposes only what the caller needs to continue the flow — the opaque
 * reservation id, its state and hold expiry — never internal coupon counters or
 * other customers' data. Ownership is enforced in the Action/controller; this
 * resource assumes an authorized read.
 *
 * @mixin CouponReservation
 */
final class CouponReservationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var CouponReservation $r */
        $r = $this->resource;

        return [
            'id' => (string) $r->id,
            'couponCode' => $r->relationLoaded('coupon') ? $r->coupon?->code : null,
            'quoteId' => $r->relationLoaded('quote') ? $r->quote?->public_id : null,
            'status' => $r->effectiveStatus()->value,
            'reservedAt' => $r->reserved_at?->toIso8601String(),
            'expiresAt' => $r->expires_at?->toIso8601String(),
            'consumedAt' => $r->consumed_at?->toIso8601String(),
            'releasedAt' => $r->released_at?->toIso8601String(),
            'releaseReason' => $r->release_reason,
        ];
    }
}
