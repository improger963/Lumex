<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Coupon;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Coupon definition projection (Backend V5 §18 / §29).
 *
 * Confidential: rendered only behind the coupons capability. `internal_notes`
 * and the actor ids are hidden by the model, so they never leak. Benefit numbers
 * come back in AMD major (fixed) or percent, matching the editor. `type`/`value`
 * mirror the legacy V1 admin shape (percent|fixed) for a drop-in adapter, while
 * `benefitType` exposes the full server taxonomy (incl. promotion|free_shipping).
 *
 * @mixin Coupon
 */
final class CouponResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Coupon $c */
        $c = $this->resource;

        $legacyType = match ($c->benefit_type?->value) {
            'percent' => 'percent',
            'fixed' => 'fixed',
            default => null,
        };

        return [
            'id' => (string) $c->id,
            'code' => $c->code,
            'name' => $c->name,
            'benefitType' => $c->benefit_type?->value,
            'benefitLabel' => $c->benefit_type?->label(),
            'type' => $legacyType,
            'value' => $legacyType === 'fixed'
                ? $this->major($c->amount_minor)
                : ($legacyType === 'percent' ? $c->percent : null),
            'percent' => $c->percent,
            'amount' => $this->major($c->amount_minor),
            'cap' => $this->major($c->cap_minor),
            'currency' => $c->currency,
            'promotionId' => $c->promotion_id !== null ? (string) $c->promotion_id : null,
            'customerGroup' => $c->customer_group,
            'active' => (bool) $c->is_active,
            'firstOrderOnly' => (bool) $c->first_order_only,
            'startsAt' => $c->starts_at?->toIso8601String(),
            'expiresAt' => $c->expires_at?->toIso8601String(),
            'minSubtotal' => $this->major($c->min_subtotal_minor),
            'usageLimit' => $c->usage_limit,
            'perUserLimit' => $c->per_user_limit,
            'usedCount' => (int) $c->used_count,
            'targets' => $c->relationLoaded('targets')
                ? $c->targets->map(fn ($t) => [
                    'type' => (string) $t->target_type,
                    'id' => $t->target_id !== null ? (string) $t->target_id : null,
                    'value' => $t->target_key,
                    'exclude' => (bool) $t->is_exclusion,
                ])->values()->all()
                : null,
            'version' => (int) $c->version,
        ];
    }
}
