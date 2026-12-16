<?php

namespace App\Services\Pricing;

use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\Promotion;
use App\Support\Qty;
use Illuminate\Database\Eloquent\Builder;

/**
 * Today's daily-offer read surface (Backend V5 §20).
 *
 * Selection only — never a competing engine. Candidates are flagged
 * promotions ordered by display_priority; each one is gated on the three
 * authoritative platform facts (published product, positive available
 * inventory, an effective price from PricingEngine) before it may be
 * displayed as purchasable. Windows are returned verbatim for the client
 * countdown: no synthetic deadlines, no rollover — an expired offer simply
 * stops qualifying until an administrator configures the next one (§20).
 * The CMS banner/homepage work plugs into this same shape later.
 */
final class DailyOffers
{
    public function __construct(private readonly PricingEngine $engine) {}

    /**
     * The featured offer for this buyer, or null when none qualifies.
     *
     * @return array{
     *     promotion_id: int,
     *     reference: string,
     *     sellable_type: string,
     *     sellable_id: int,
     *     product_id: int,
     *     title: string|null,
     *     description: string|null,
     *     media_ref: string|null,
     *     starts_at: string,
     *     ends_at: string,
     *     purchasable: bool,
     *     price: array<string, mixed>|null
     * }|null
     */
    public function current(PricingContext $ctx): ?array
    {
        $candidates = Promotion::query()
            ->where('is_daily_offer', true)
            ->whereIn('status', [PromotionStatus::Active->value, PromotionStatus::Scheduled->value])
            ->where(fn (Builder $q) => $q->whereNull('starts_at')->orWhere('starts_at', '<=', $ctx->at))
            ->where(fn (Builder $q) => $q->whereNull('ends_at')->orWhere('ends_at', '>', $ctx->at))
            ->with(['targets', 'benefits'])
            ->orderBy('display_priority')
            ->orderBy('id')
            ->get();

        foreach ($candidates as $promotion) {
            $offer = $this->qualify($promotion, $ctx);

            if ($offer !== null) {
                return $offer;
            }
        }

        return null;
    }

    /** @return array<string, mixed>|null */
    private function qualify(Promotion $promotion, PricingContext $ctx): ?array
    {
        $target = $promotion->targets->firstWhere('is_exclusion', false);

        if ($target === null || ! in_array($target->target_type, [PromotionTargetType::Product, PromotionTargetType::Variant], true)) {
            return null;
        }

        $sellableType = $target->target_type === PromotionTargetType::Variant
            ? InventoryBalance::SELLABLE_VARIANT
            : InventoryBalance::SELLABLE_PRODUCT;

        $product = $sellableType === InventoryBalance::SELLABLE_VARIANT
            ? Product::query()->whereHas('variants', fn (Builder $q) => $q->whereKey($target->target_id))->first()
            : Product::query()->whereKey($target->target_id)->first();

        // Authoritative publication gate (§20).
        if ($product === null || ! $product->isPublished()) {
            return null;
        }

        // Authoritative availability gate: unavailable ≠ purchasable (§20).
        $available = '0';
        InventoryBalance::query()
            ->where('sellable_type', $sellableType)
            ->where('sellable_id', (int) $target->target_id)
            ->get(['on_hand_qty', 'reserved_qty'])
            ->each(function (InventoryBalance $balance) use (&$available): void {
                $available = Qty::add($available, $balance->availableQty());
            });

        $purchasable = Qty::isPositive($available);

        $card = $this->engine->priceSellable($sellableType, (int) $target->target_id, $ctx);

        if ($card === null) {
            return null; // no valid price ⇒ nothing to feature (§06)
        }

        return [
            'promotion_id' => (int) $promotion->id,
            'reference' => (string) $promotion->reference,
            'sellable_type' => $sellableType,
            'sellable_id' => (int) $target->target_id,
            'product_id' => (int) $product->id,
            'title' => $promotion->translationValue('title'),
            'description' => $promotion->translationValue('description'),
            'media_ref' => $promotion->media_ref,
            'starts_at' => $promotion->starts_at?->toIso8601String() ?? $ctx->at->toIso8601String(),
            'ends_at' => $promotion->ends_at?->toIso8601String() ?? '',
            'purchasable' => $purchasable,
            'price' => $card->toArray(),
        ];
    }
}
