<?php

namespace App\Services\Pricing;

use App\Enums\CustomerPricingGroup;
use App\Models\CustomerPricingAssignment;
use App\Models\PriceList;
use App\Models\User;
use Carbon\CarbonImmutable;

/**
 * Immutable commercial context for one pricing pass (Backend V5 §03 / §08).
 *
 * Everything the engine is allowed to know about the buyer: the resolved
 * server-side pricing group (never a client-claimed tier), an optional
 * customer-specific price list from an active assignment, the evaluation
 * instant (UTC; business-timezone display is a presentation concern) and an
 * optional normalized coupon code. `bypassVisibility` exists solely for
 * authorized admin previews (§26) — regular paths never set it.
 */
final class PricingContext
{
    private function __construct(
        public readonly ?User $user,
        public readonly ?CustomerPricingGroup $group,
        public readonly ?PriceList $assignedList,
        public readonly CarbonImmutable $at,
        public readonly ?string $couponCode,
        public readonly bool $bypassVisibility,
    ) {}

    public static function guest(?string $couponCode = null, ?CarbonImmutable $at = null): self
    {
        return new self(null, null, null, $at ?? CarbonImmutable::now('UTC'), self::normalize($couponCode), false);
    }

    /** Resolves the live commercial classification server-side (§08). */
    public static function forUser(
        ?User $user,
        ?string $couponCode = null,
        ?CarbonImmutable $at = null,
        bool $bypassVisibility = false,
    ): self {
        $at ??= CarbonImmutable::now('UTC');

        $assignment = null;
        if ($user !== null) {
            $assignment = CustomerPricingAssignment::query()
                ->where('user_id', $user->id)
                ->where('is_active', true)
                ->where('assigned_at', '<=', $at)
                ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', $at))
                ->latest('assigned_at')
                ->first();
        }

        return new self(
            $user,
            $assignment?->group,
            $assignment?->priceList,
            $at,
            self::normalize($couponCode),
            $bypassVisibility,
        );
    }

    public function withCoupon(?string $couponCode): self
    {
        return new self(
            $this->user,
            $this->group,
            $this->assignedList,
            $this->at,
            self::normalize($couponCode),
            $this->bypassVisibility,
        );
    }

    public function userId(): ?int
    {
        return $this->user?->id;
    }

    public static function normalize(?string $code): ?string
    {
        $code = strtoupper(trim((string) $code));

        return $code === '' ? null : $code;
    }
}
