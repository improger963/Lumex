<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CouponBenefitType;
use App\Enums\CustomerPricingGroup;
use App\Exceptions\ApiException;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Coupon;
use App\Models\CouponTarget;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Promotion;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create or update a coupon campaign (Backend V5 §18).
 *
 * Codes are normalized (trim + upper-case) and unique — including against
 * soft-deleted rows, so a retired campaign's code can never be reissued and
 * old customer inputs suddenly become live. Benefit fields are validated
 * against the benefit type: percent/fixed coupons carry their numbers,
 * `promotion`-linked coupons must reference a real promotion and carry no
 * direct benefit (the benefit is computed exactly once, via
 * PromotionEngine's requires_coupon condition). Product/customer restriction
 * rows are replaced atomically and every target id is verified to exist —
 * dangling references are refused here, never silently ignored at price time.
 */
final class UpsertCoupon
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @param  list<array{type: string, id: int|string, exclude?: bool}>|null  $targets
     * @return array{coupon: Coupon, created: bool}
     */
    public function handle(User $actor, array $input, ?Coupon $coupon = null, ?array $targets = null): array
    {
        $created = $coupon === null;

        // An update is a PARTIAL edit: the code is optional in the request
        // contract, so a payload that only flips `active` must not be refused
        // for a missing code — the stored code stays authoritative until it is
        // explicitly changed.
        $rawCode = array_key_exists('code', $input)
            ? (string) $input['code']
            : (string) ($coupon?->code ?? '');
        $code = Coupon::normalizeCode($rawCode);

        if ($code === '') {
            throw new ApiException(422, 'CODE_REQUIRED', __('promotions.errors.CODE_REQUIRED'));
        }

        // Unique even across soft-deleted rows (§18 anti-reissue).
        $clash = Coupon::withTrashed()->where('code', $code)->exists();
        if ($clash && ($created || $coupon->code !== $code)) {
            throw new ApiException(409, 'CODE_TAKEN', __('promotions.errors.CODE_TAKEN'));
        }

        $benefit = isset($input['benefit_type'])
            ? CouponBenefitType::from((string) $input['benefit_type'])
            : $coupon?->benefit_type;

        if ($benefit === null) {
            throw new ApiException(422, 'BENEFIT_REQUIRED', __('promotions.errors.BENEFIT_REQUIRED'));
        }

        $promotionId = array_key_exists('promotion_id', $input) ? $input['promotion_id'] : $coupon?->promotion_id;

        if ($benefit === CouponBenefitType::Promotion) {
            if ($promotionId === null || Promotion::query()->whereKey($promotionId)->doesntExist()) {
                throw new ApiException(422, 'PROMOTION_LINK_REQUIRED', __('promotions.errors.PROMOTION_LINK_REQUIRED'));
            }
        } elseif ($benefit === CouponBenefitType::Percent) {
            $percent = (int) ($input['percent'] ?? $coupon?->percent ?? 0);
            if ($percent < 1 || $percent > 100) {
                throw new ApiException(422, 'PERCENT_INVALID', __('promotions.errors.PERCENT_INVALID'));
            }
        } elseif ($benefit === CouponBenefitType::Fixed) {
            $amount = $this->toMinor($input['amount'] ?? null) ?? $coupon?->amount_minor ?? 0;
            if ($amount < 1) {
                throw new ApiException(422, 'AMOUNT_INVALID', __('promotions.errors.AMOUNT_INVALID'));
            }
        }

        $startsAt = $input['starts_at'] ?? $coupon?->starts_at;
        $expiresAt = $input['expires_at'] ?? $coupon?->expires_at;
        if ($startsAt !== null && $expiresAt !== null && $startsAt >= $expiresAt) {
            throw new ApiException(422, 'WINDOW_INVALID', __('promotions.errors.WINDOW_INVALID'));
        }

        if ($coupon === null) {
            $coupon = new Coupon(['code' => $code]);
            $coupon->created_by = $actor->id;
        } else {
            $this->guardVersion((int) $coupon->version, $input['expected_version'] ?? null);
        }

        $coupon->fill([
            'code' => $code,
            'name' => $input['name'] ?? $coupon->name,
            'promotion_id' => $benefit === CouponBenefitType::Promotion ? $promotionId : null,
            'benefit_type' => $benefit->value,
            'percent' => $benefit === CouponBenefitType::Percent ? (int) ($input['percent'] ?? 0) : null,
            'amount_minor' => $benefit === CouponBenefitType::Fixed
                ? ($this->toMinor($input['amount'] ?? null) ?? $coupon->amount_minor)
                : null,
            'cap_minor' => $this->toMinor($input['cap'] ?? null),
            'currency' => config('lumex.pricing.currency', 'AMD'),
            'is_active' => (bool) ($input['is_active'] ?? $coupon->is_active ?? false),
            'starts_at' => $startsAt,
            'expires_at' => $expiresAt,
            'min_subtotal_minor' => $this->toMinor($input['min_subtotal'] ?? null),
            'usage_limit' => isset($input['usage_limit']) ? (int) $input['usage_limit'] : null,
            'per_user_limit' => isset($input['per_user_limit']) ? (int) $input['per_user_limit'] : null,
            'customer_group' => $input['customer_group'] ?? $coupon->customer_group,
            'first_order_only' => (bool) ($input['first_order_only'] ?? $coupon->first_order_only ?? false),
            'internal_notes' => $input['internal_notes'] ?? $coupon->internal_notes,
        ]);

        if ($coupon->customer_group !== null
            && ! in_array($coupon->customer_group, array_column(CustomerPricingGroup::cases(), 'value'), true)) {
            throw new ApiException(422, 'GROUP_INVALID', __('promotions.errors.GROUP_INVALID'));
        }

        DB::transaction(function () use ($coupon, $actor, $created, $targets, $input): void {
            $coupon->updated_by = $actor->id;
            $coupon->save();

            if ($targets !== null || array_key_exists('targets', $input)) {
                $coupon->targets()->delete();
                foreach ($this->validateTargets($targets ?? []) as $row) {
                    CouponTarget::query()->create(['coupon_id' => $coupon->id] + $row);
                }
            }

            if (! $created) {
                $this->bumpVersion($coupon);
            }
        });

        $coupon->refresh();

        $this->emit(
            $this->request,
            $created ? AuditEvent::CouponCreated : AuditEvent::CouponUpdated,
            $created ? 'coupon.created' : 'coupon.updated',
            'coupon',
            (string) $coupon->id,
            [(string) $coupon->id],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version', 'targets'])->all()),
            auditMeta: ['code' => $coupon->code, 'benefit_type' => $coupon->benefit_type->value],
            version: (int) $coupon->version,
        );

        // Price/promotion cache invalidation lands with v5-cache (§27/§34).

        return ['coupon' => $coupon, 'created' => $created];
    }

    /**
     * Existence-verify every restriction target (§18); string target_keys
     * (none for coupons today, mirroring promotion targets) pass through.
     *
     * @param  list<array{type: string, id: int|string, exclude?: bool}>  $targets
     * @return list<array{target_type: string, target_id: int, target_key: string|null, is_exclusion: bool}>
     */
    private function validateTargets(array $targets): array
    {
        $rows = [];

        $models = [
            'product' => Product::class,
            'variant' => ProductVariant::class,
            'category' => Category::class,
            'brand' => Brand::class,
            'customer' => User::class,
        ];

        foreach ($targets as $target) {
            $type = (string) $target['type'];

            if (! isset($models[$type])) {
                throw new ApiException(422, 'TARGET_INVALID', __('promotions.errors.TARGET_INVALID'));
            }

            $id = (int) $target['id'];

            if ($id <= 0 || ! $models[$type]::query()->whereKey($id)->exists()) {
                throw new ApiException(422, 'TARGET_NOT_FOUND', __('promotions.errors.TARGET_NOT_FOUND'));
            }

            $rows[] = [
                'target_type' => $type,
                'target_id' => $id,
                'target_key' => null,
                'is_exclusion' => (bool) ($target['exclude'] ?? false),
            ];
        }

        return $rows;
    }
}
