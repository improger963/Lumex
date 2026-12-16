<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\PromotionTarget;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Configure a daily offer as a unified promotion (Backend V5 §20).
 *
 * A daily offer is NOT a second entity or engine: it is a Promotion flagged
 * `is_daily_offer` with exactly one product/variant target and one line-level
 * benefit, so the storefront surface and the price cards read the same rows
 * the PricingEngine prices with (§12). Windows must be explicit and forward-
 * looking — an expired offer is never silently rolled over, renewing one is
 * an administrative write like any other (§20 "no auto-renew", no fake
 * countdowns: callers display starts_at/ends_at as-is).
 */
final class UpsertDailyOffer
{
    use RecordsPricingMutation;

    /** A daily offer spans at most a week; "daily" stays honest. */
    private const MAX_SPAN_DAYS = 7;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{promotion: Promotion, created: bool}
     */
    public function handle(User $actor, array $input, ?Promotion $promotion = null): array
    {
        $created = $promotion === null;

        if ($promotion !== null) {
            $this->guardVersion((int) $promotion->version, $input['expected_version'] ?? null);

            if (! $promotion->is_daily_offer) {
                throw new ApiException(422, 'NOT_A_DAILY_OFFER', __('promotions.errors.NOT_A_DAILY_OFFER'));
            }
        }

        $sellable = $this->resolveSellable($input);

        $startsAt = $input['starts_at'] ?? $promotion?->starts_at;
        $endsAt = $input['ends_at'] ?? $promotion?->ends_at;

        if ($startsAt === null || $endsAt === null) {
            throw new ApiException(422, 'WINDOW_REQUIRED', __('promotions.errors.WINDOW_REQUIRED'));
        }

        $start = new \DateTimeImmutable((string) $startsAt);
        $end = new \DateTimeImmutable((string) $endsAt);

        if ($end <= $start || $end <= new \DateTimeImmutable) {
            // Backdate-free and renew-free: the window must still be live (§20).
            throw new ApiException(422, 'WINDOW_EXPIRED', __('promotions.errors.WINDOW_EXPIRED'));
        }

        if ($end > $start->modify('+'.self::MAX_SPAN_DAYS.' days')) {
            throw new ApiException(422, 'WINDOW_TOO_LONG', __('promotions.errors.WINDOW_TOO_LONG'));
        }

        [$benefitType, $benefitColumns] = $this->resolveBenefit($input, $promotion);

        $title = (string) ($input['title'] ?? '');
        $description = (string) ($input['description'] ?? '');

        if (trim($title) === '' || trim($description) === '') {
            throw new ApiException(422, 'CONTENT_REQUIRED', __('promotions.errors.CONTENT_REQUIRED'));
        }

        $status = isset($input['status'])
            ? (PromotionStatus::tryFrom((string) $input['status']) ?? throw new ApiException(422, 'STATUS_INVALID', __('promotions.errors.STATUS_INVALID')))
            : ($promotion?->status ?? PromotionStatus::Draft);

        if (in_array($status, [PromotionStatus::Archived, PromotionStatus::Expired], true)) {
            throw new ApiException(422, 'STATUS_INVALID', __('promotions.errors.STATUS_INVALID'));
        }

        $displayPriority = (int) ($input['display_priority'] ?? $promotion?->display_priority ?? 100);
        $mediaRef = $input['media_ref'] ?? $promotion?->media_ref ?? null;

        if ($promotion === null) {
            $promotion = new Promotion([
                'reference' => DocumentNumbers::next('DOFF', 'promotions', 'reference'),
            ]);
            $promotion->created_by = $actor->id;
            $promotion->status = PromotionStatus::Draft;
        }

        $promotion->fill([
            'status' => $status,
            'priority' => (int) ($input['priority'] ?? $promotion->priority ?? 50),
            'is_exclusive' => (bool) ($input['is_exclusive'] ?? $promotion->is_exclusive ?? false),
            'starts_at' => $start,
            'ends_at' => $end,
            'is_daily_offer' => true,
            'display_priority' => max(1, min($displayPriority, 1_000)),
            'media_ref' => $mediaRef,
            'internal_notes' => $input['internal_notes'] ?? $promotion->internal_notes,
        ]);

        if ($status === PromotionStatus::Active && $promotion->activated_at === null) {
            $promotion->activated_at = now();
        }

        DB::transaction(function () use ($actor, $promotion, $created, $sellable, $benefitType, $benefitColumns, $input, $title, $description): void {
            $promotion->updated_by = $actor->id;
            $promotion->save();

            $promotion->targets()->delete();
            PromotionTarget::query()->create([
                'promotion_id' => $promotion->id,
                'target_type' => $sellable['type']->value,
                'target_id' => $sellable['id'],
                'is_exclusion' => false,
            ]);

            $promotion->benefits()->delete();
            PromotionBenefit::query()->create([
                'promotion_id' => $promotion->id,
                'type' => $benefitType->value,
                'currency' => config('lumex.pricing.currency', 'AMD'),
            ] + $benefitColumns);

            // §20 localized title/description; locale keys come from input.
            $promotion->setTranslations([
                (string) ($input['locale'] ?? config('lumex.default_locale', 'hy')) => [
                    'title' => $title,
                    'description' => $description,
                ],
            ]);

            if (! $created) {
                $this->bumpVersion($promotion);
            }
        });

        $promotion->refresh();

        $this->emit(
            $this->request,
            $created ? AuditEvent::PromotionCreated : AuditEvent::PromotionUpdated,
            $created ? 'daily_offer.created' : 'daily_offer.updated',
            'promotion',
            (string) $promotion->id,
            [(string) $sellable['product']->id],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version'])->all()),
            auditMeta: ['reference' => $promotion->reference, 'daily_offer' => true],
            version: (int) $promotion->version,
        );

        return ['promotion' => $promotion, 'created' => $created];
    }

    /** Exactly one line benefit: a sale price or a percent (§20/§15). */
    private function resolveBenefit(array $input, ?Promotion $promotion): array
    {
        $salePrice = array_key_exists('sale_price', $input) ? $this->toMinor($input['sale_price']) : null;
        $percent = array_key_exists('percent', $input) ? (int) $input['percent'] : null;

        if (($salePrice === null) === ($percent === null)) {
            throw new ApiException(422, 'BENEFIT_EXCLUSIVE', __('promotions.errors.BENEFIT_EXCLUSIVE'));
        }

        if ($percent !== null) {
            if ($percent < 1 || $percent > 99) {
                throw new ApiException(422, 'PERCENT_INVALID', __('promotions.errors.PERCENT_INVALID'));
            }

            return [PromotionBenefitType::Percent, ['percent' => $percent]];
        }

        if ($salePrice === null || $salePrice <= 0) {
            throw new ApiException(422, 'PRICE_INVALID', __('promotions.errors.PRICE_INVALID'));
        }

        return [PromotionBenefitType::SalePrice, ['sale_price_minor' => $salePrice]];
    }

    /**
     * @return array{type: string, id: int, product: Product}
     */
    private function resolveSellable(array $input): array
    {
        $type = (string) ($input['sellable_type'] ?? '');
        $id = (int) ($input['sellable_id'] ?? 0);

        if ($type === InventoryBalance::SELLABLE_PRODUCT) {
            $product = Product::query()->whereKey($id)->first()
                ?? throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('promotions.errors.SELLABLE_NOT_FOUND'));

            return ['type' => PromotionTargetType::Product, 'id' => (int) $product->id, 'product' => $product];
        }

        if ($type === InventoryBalance::SELLABLE_VARIANT) {
            $variant = ProductVariant::query()->with('product')->whereKey($id)->first();

            if ($variant === null || $variant->product === null) {
                throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('promotions.errors.SELLABLE_NOT_FOUND'));
            }

            return ['type' => PromotionTargetType::Variant, 'id' => (int) $variant->id, 'product' => $variant->product];
        }

        throw new ApiException(422, 'SELLABLE_INVALID', __('promotions.errors.SELLABLE_INVALID'));
    }
}
