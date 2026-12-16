<?php

namespace App\Http\Resources;

use App\Domain\Money;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Public coupon-validation result (Backend V5 §18 / §28).
 *
 * Wraps the array CouponValidator produces and maps it onto the legacy
 * `validateCoupon` storefront contract (valid/type/value/discount/reason) so the
 * existing cart UI needs no translation layer. Only the fields a customer is
 * allowed to learn are emitted — no internal notes, no per-user counters, no
 * cost data. Reasons use the stable machine vocabulary the client switches on.
 *
 * @mixin array<string, mixed>
 */
final class CouponValidationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var array<string, mixed> $data */
        $data = $this->resource;

        $coupon = $data['coupon'] ?? null;
        $valid = (bool) ($data['valid'] ?? false);
        $benefitType = $data['benefit_type'] ?? null;

        $out = [
            'valid' => $valid,
            'reason' => $data['reason'] ?? null,
            'discount' => $this->major((int) ($data['discount_minor'] ?? 0)),
            'benefitType' => $benefitType,
        ];

        if ($coupon !== null) {
            $legacyType = in_array($benefitType, ['percent', 'fixed'], true) ? $benefitType : null;

            $out += [
                'code' => $coupon->code,
                'type' => $legacyType,
                'value' => $legacyType === 'fixed'
                    ? $this->major($coupon->amount_minor)
                    : ($legacyType === 'percent' ? $coupon->percent : null),
                'minSubtotal' => $this->major($coupon->min_subtotal_minor),
                'expiresAt' => $coupon->expires_at?->toIso8601String(),
            ];
        }

        return $out;
    }

    private function major(?int $minorUnits): ?float
    {
        return $minorUnits === null ? null : (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
