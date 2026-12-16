<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PromotionStatus;
use App\Exceptions\ApiException;
use App\Models\Coupon;
use App\Models\Promotion;
use App\Models\User;
use App\Services\Pricing\PricingRevision;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Retire a promotion (Backend V5 §17 / §29).
 *
 * Soft delete only — usage history and quote snapshots keep their foreign
 * keys (§24 immutability). An Active campaign cannot vanish mid-flight:
 * pause or archive it first, so the removal is always a deliberate two-step
 * against something that is provably not pricing right now.
 */
final class DeletePromotion
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    public function handle(User $actor, Promotion $promotion, mixed $expectedVersion = null): Promotion
    {
        $this->guardVersion((int) $promotion->version, $expectedVersion);

        $effective = $promotion->effectiveStatus();

        if ($effective === PromotionStatus::Active) {
            throw new ApiException(409, 'PROMOTION_ACTIVE', __('promotions.errors.PROMOTION_ACTIVE'));
        }

        DB::transaction(function () use ($actor, $promotion): void {
            // Linked coupons stay alive but lose their delegated benefit
            // (§18): refuse the delete rather than silently orphan them.
            if (Coupon::query()->where('promotion_id', $promotion->id)->exists()) {
                throw new ApiException(409, 'COUPON_LINKED', __('promotions.errors.COUPON_LINKED'));
            }

            $promotion->forceFill(['updated_by' => $actor->id])->save();
            $promotion->delete();
        });

        PricingRevision::bump('global'); // rule removed → quotes stale (§24)

        $this->emit(
            $this->request,
            AuditEvent::PromotionDeleted,
            'promotion.deleted',
            'promotion',
            (string) $promotion->id,
            [(string) $promotion->id],
            $actor,
            auditMeta: ['reference' => $promotion->reference],
            version: (int) $promotion->version,
            invalidates: ['promotions', 'quotes'],
        );

        return $promotion;
    }
}
