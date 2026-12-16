<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CustomerPricingGroup;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionConditionType;
use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use App\Exceptions\ApiException;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\PromotionCondition;
use App\Models\PromotionTarget;
use App\Models\User;
use App\Services\Pricing\PricingRevision;
use App\Support\DocumentNumbers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create or update a promotion with its full rule set (Backend V5 §12–§17).
 *
 * One write = definition + targets + conditions + benefits, replaced atomically
 * so a half-updated rule can never be priced against. Benefits are validated
 * per type here — the engines never re-check or repair them (§14/§15). The
 * stored status is operator intent; the effective state at price time is
 * derived from the window (§17), so this Action only refuses nonsense
 * transitions (an archived campaign is frozen, not editable). Daily offers
 * have their own narrower Action (§20); the flag can never be toggled here.
 */
final class UpsertPromotion
{
    use RecordsPricingMutation;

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

            if ($promotion->status === PromotionStatus::Archived) {
                throw new ApiException(422, 'ALREADY_ARCHIVED', __('promotions.errors.ALREADY_ARCHIVED'));
            }

            if ($promotion->is_daily_offer) {
                throw new ApiException(422, 'IS_DAILY_OFFER', __('promotions.errors.IS_DAILY_OFFER'));
            }
        }

        $status = isset($input['status'])
            ? (PromotionStatus::tryFrom((string) $input['status']) ?? throw new ApiException(422, 'STATUS_INVALID', __('promotions.errors.STATUS_INVALID')))
            : ($promotion?->status ?? PromotionStatus::Draft);

        if ($status === PromotionStatus::Archived) {
            // Archiving is an explicit lifecycle transition, not a field edit.
            throw new ApiException(422, 'STATUS_INVALID', __('promotions.errors.STATUS_INVALID'));
        }

        [$startsAt, $endsAt] = $this->resolveWindow($input, $promotion);

        $targets = $this->resolveTargets($input['targets'] ?? null);
        $conditions = $this->resolveConditions($input['conditions'] ?? null);
        $benefits = $this->resolveBenefits($input['benefits'] ?? null);

        if ($created && $benefits === []) {
            throw new ApiException(422, 'BENEFIT_REQUIRED', __('promotions.errors.BENEFIT_REQUIRED'));
        }

        // Campaign labels are translations (title/description) — there is no
        // name column, so an untranslated campaign is refused here (§12).
        $translations = isset($input['translations']) && is_array($input['translations']) ? $input['translations'] : null;

        $this->assertTranslations($translations, $created);

        if ($promotion === null) {
            $promotion = new Promotion([
                'reference' => DocumentNumbers::next('PROM', 'promotions', 'reference'),
            ]);
            $promotion->created_by = $actor->id;
        }

        $promotion->fill([
            'status' => $status,
            'priority' => max(1, min((int) ($input['priority'] ?? $promotion->priority ?? 50), 1_000)),
            'is_exclusive' => (bool) ($input['is_exclusive'] ?? $promotion->is_exclusive ?? false),
            'starts_at' => $startsAt,
            'ends_at' => $endsAt,
            'usage_limit' => array_key_exists('usage_limit', $input) ? $this->positiveInt($input['usage_limit']) : $promotion->usage_limit,
            'per_customer_limit' => array_key_exists('per_customer_limit', $input) ? $this->positiveInt($input['per_customer_limit']) : $promotion->per_customer_limit,
            'media_ref' => $input['media_ref'] ?? $promotion->media_ref,
            'internal_notes' => $input['internal_notes'] ?? $promotion->internal_notes,
        ]);

        if ($status === PromotionStatus::Active && $promotion->activated_at === null) {
            $promotion->activated_at = now();
        }

        DB::transaction(function () use ($actor, $promotion, $created, $targets, $conditions, $benefits, $translations): void {
            $promotion->updated_by = $actor->id;
            $promotion->save();

            if ($targets !== null) {
                $promotion->targets()->delete();
                foreach ($targets as $target) {
                    PromotionTarget::query()->create(['promotion_id' => $promotion->id] + $target);
                }
            }

            if ($conditions !== null) {
                $promotion->conditions()->delete();
                foreach ($conditions as $condition) {
                    PromotionCondition::query()->create(['promotion_id' => $promotion->id] + $condition);
                }
            }

            if ($benefits !== null) {
                $promotion->benefits()->delete();
                foreach ($benefits as $benefit) {
                    PromotionBenefit::query()->create(['promotion_id' => $promotion->id] + $benefit);
                }
            }

            if ($translations !== null) {
                $promotion->setTranslations($translations);
            }

            if (! $created) {
                $this->bumpVersion($promotion);
            }
        });

        $promotion->refresh();

        if (! $created) {
            PricingRevision::bump('global'); // rule change invalidates stored quotes (§24)
        }

        $this->emit(
            $this->request,
            $created ? AuditEvent::PromotionCreated : AuditEvent::PromotionUpdated,
            $created ? 'promotion.created' : 'promotion.updated',
            'promotion',
            (string) $promotion->id,
            [(string) $promotion->id],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version', 'targets', 'conditions', 'benefits', 'translations'])->all()),
            auditMeta: ['reference' => $promotion->reference],
            version: (int) $promotion->version,
            invalidates: ['promotions', 'quotes'],
        );

        return ['promotion' => $promotion, 'created' => $created];
    }

    /**
     * @param  array<string, array{title?: string, description?: string}>|null  $translations
     */
    private function assertTranslations(?array $translations, bool $created): void
    {
        if ($translations === null) {
            if ($created) {
                throw new ApiException(422, 'CONTENT_REQUIRED', __('promotions.errors.CONTENT_REQUIRED'));
            }

            return;
        }

        foreach ($translations as $locale => $rows) {
            if (trim((string) ($rows['title'] ?? '')) === '') {
                throw new ApiException(422, 'CONTENT_REQUIRED', __('promotions.errors.CONTENT_REQUIRED'));
            }
        }
    }

    /**
     * @return array{0: ?\DateTimeImmutable, 1: ?\DateTimeImmutable}
     */
    private function resolveWindow(array $input, ?Promotion $promotion): array
    {
        $startsAt = array_key_exists('starts_at', $input)
            ? ($input['starts_at'] !== null ? new \DateTimeImmutable((string) $input['starts_at']) : null)
            : $promotion?->starts_at;
        $endsAt = array_key_exists('ends_at', $input)
            ? ($input['ends_at'] !== null ? new \DateTimeImmutable((string) $input['ends_at']) : null)
            : $promotion?->ends_at;

        if ($startsAt !== null && $endsAt !== null && $endsAt <= $startsAt) {
            throw new ApiException(422, 'WINDOW_INVALID', __('promotions.errors.WINDOW_INVALID'));
        }

        return [$startsAt, $endsAt];
    }

    /**
     * Null means "leave the existing target set untouched"; a supplied list is
     * validated id-by-id — dangling references are refused, never ignored.
     *
     * @return list<array<string, mixed>>|null
     */
    private function resolveTargets(mixed $raw): ?array
    {
        if ($raw === null || ! is_array($raw)) {
            return $raw === null ? null : throw new ApiException(422, 'TARGET_INVALID', __('promotions.errors.TARGET_INVALID'));
        }

        $models = [
            PromotionTargetType::Product->value => Product::class,
            PromotionTargetType::Variant->value => ProductVariant::class,
            PromotionTargetType::Category->value => Category::class,
            PromotionTargetType::Brand->value => Brand::class,
        ];

        $rows = [];

        foreach ($raw as $target) {
            $type = PromotionTargetType::tryFrom((string) ($target['type'] ?? ''))
                ?? throw new ApiException(422, 'TARGET_INVALID', __('promotions.errors.TARGET_INVALID'));

            $id = (int) ($target['id'] ?? 0);

            if ($type === PromotionTargetType::CustomerGroup) {
                // Group membership rides target_key — no numeric id (§08).
                $group = (string) ($target['value'] ?? '');

                if (CustomerPricingGroup::tryFrom($group) === null) {
                    throw new ApiException(422, 'GROUP_INVALID', __('promotions.errors.GROUP_INVALID'));
                }

                $rows[] = ['target_type' => $type->value, 'target_id' => null, 'target_key' => $group, 'is_exclusion' => (bool) ($target['exclude'] ?? false)];

                continue;
            }

            $model = $models[$type->value] ?? null;

            if ($id <= 0 || $model === null || ! $model::query()->whereKey($id)->exists()) {
                throw new ApiException(422, 'TARGET_NOT_FOUND', __('promotions.errors.TARGET_NOT_FOUND'));
            }

            $rows[] = ['target_type' => $type->value, 'target_id' => $id, 'target_key' => null, 'is_exclusion' => (bool) ($target['exclude'] ?? false)];
        }

        return $rows;
    }

    /**
     * @return list<array<string, mixed>>|null
     */
    private function resolveConditions(mixed $raw): ?array
    {
        if ($raw === null) {
            return null;
        }

        if (! is_array($raw)) {
            throw new ApiException(422, 'CONDITION_INVALID', __('promotions.errors.CONDITION_INVALID'));
        }

        $rows = [];

        foreach ($raw as $condition) {
            $type = PromotionConditionType::tryFrom((string) ($condition['type'] ?? ''))
                ?? throw new ApiException(422, 'CONDITION_INVALID', __('promotions.errors.CONDITION_INVALID'));

            $row = ['type' => $type->value];

            switch ($type) {
                case PromotionConditionType::MinQuantity:
                    $qty = (string) ($condition['qty'] ?? '');

                    if (! preg_match('/^\d{1,6}(\.\d{1,3})?$/', $qty) || bccomp($qty, '0', 3) <= 0) {
                        throw new ApiException(422, 'QTY_INVALID', __('promotions.errors.QTY_INVALID'));
                    }

                    $row['operand_qty'] = $qty;
                    break;

                case PromotionConditionType::MinEligibleSubtotal:
                    $minor = $this->toMinor($condition['min_subtotal'] ?? null);

                    if ($minor === null || $minor <= 0) {
                        throw new ApiException(422, 'AMOUNT_INVALID', __('promotions.errors.AMOUNT_INVALID'));
                    }

                    $row['operand_minor'] = $minor;
                    break;

                case PromotionConditionType::RequiresCoupon:
                    $code = trim((string) ($condition['code'] ?? ''));

                    if ($code === '') {
                        throw new ApiException(422, 'CODE_REQUIRED', __('promotions.errors.CODE_REQUIRED'));
                    }

                    $row['operand_value'] = mb_strtoupper($code);
                    break;

                case PromotionConditionType::CustomerGroup:
                    $group = (string) ($condition['group'] ?? '');

                    if (CustomerPricingGroup::tryFrom($group) === null) {
                        throw new ApiException(422, 'GROUP_INVALID', __('promotions.errors.GROUP_INVALID'));
                    }

                    $row['operand_value'] = $group;
                    break;
            }

            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * Every supplied benefit is validated against its type (§14); at least one
     * must exist on create. Amounts arrive in AMD major and are stored minor.
     *
     * @return list<array<string, mixed>>|null
     */
    private function resolveBenefits(mixed $raw): ?array
    {
        if ($raw === null) {
            return null;
        }

        if (! is_array($raw) || $raw === []) {
            throw new ApiException(422, 'BENEFIT_REQUIRED', __('promotions.errors.BENEFIT_REQUIRED'));
        }

        $rows = [];

        foreach ($raw as $benefit) {
            $type = PromotionBenefitType::tryFrom((string) ($benefit['type'] ?? ''))
                ?? throw new ApiException(422, 'BENEFIT_INVALID', __('promotions.errors.BENEFIT_INVALID'));

            $row = ['type' => $type->value, 'currency' => config('lumex.pricing.currency', 'AMD')];

            if (isset($benefit['cap'])) {
                $cap = $this->toMinor($benefit['cap']);

                if ($cap === null || $cap <= 0) {
                    throw new ApiException(422, 'AMOUNT_INVALID', __('promotions.errors.AMOUNT_INVALID'));
                }

                $row['cap_minor'] = $cap;
            }

            switch ($type) {
                case PromotionBenefitType::Percent:
                    $row['percent'] = $this->percent($benefit['percent'] ?? null);
                    break;

                case PromotionBenefitType::Fixed:
                case PromotionBenefitType::SubtotalReduction:
                    $row['amount_minor'] = $this->amount($benefit['amount'] ?? null);
                    break;

                case PromotionBenefitType::SalePrice:
                    $row['sale_price_minor'] = $this->amount($benefit['sale_price'] ?? null);
                    break;

                case PromotionBenefitType::FreeShipping:
                    // no numeric operand — shipping benefit only (§14)
                    break;
            }

            $rows[] = $row;
        }

        return $rows;
    }

    private function percent(mixed $raw): int
    {
        $percent = (int) $raw;

        if ($percent < 1 || $percent > 100) {
            throw new ApiException(422, 'PERCENT_INVALID', __('promotions.errors.PERCENT_INVALID'));
        }

        return $percent;
    }

    private function amount(mixed $raw): int
    {
        $minor = $this->toMinor($raw);

        if ($minor === null || $minor <= 0) {
            throw new ApiException(422, 'AMOUNT_INVALID', __('promotions.errors.AMOUNT_INVALID'));
        }

        return $minor;
    }

    private function positiveInt(mixed $raw): ?int
    {
        if ($raw === null) {
            return null;
        }

        $value = (int) $raw;

        if ($value < 1) {
            throw new ApiException(422, 'LIMIT_INVALID', __('promotions.errors.LIMIT_INVALID'));
        }

        return $value;
    }
}
