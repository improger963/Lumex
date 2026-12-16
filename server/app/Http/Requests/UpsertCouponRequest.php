<?php

namespace App\Http\Requests;

use App\Enums\CouponBenefitType;
use App\Enums\CustomerPricingGroup;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a coupon campaign (Backend V5 §18 / §29).
 *
 * Money fields (amount/cap/min_subtotal) arrive AMD major; percentages are
 * integers. benefit_type drives which fields UpsertCoupon requires (percent XOR
 * fixed amount XOR promotion link), so the rules here stay permissive and defer
 * the cross-field authority to the Action — this boundary only rejects malformed
 * scalars and shapes. Restriction targets are forwarded separately.
 */
final class UpsertCouponRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('coupons') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('coupon') === null;

        return [
            'code' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:64', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/'],
            'name' => ['nullable', 'string', 'max:180'],
            'benefitType' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:'.implode(',', CouponBenefitType::values())],
            'percent' => ['nullable', 'integer', 'min:1', 'max:100'],
            'amount' => ['nullable', 'numeric', 'gt:0'],
            'cap' => ['nullable', 'numeric', 'gt:0'],
            'promotionId' => ['nullable', 'integer', 'min:1'],
            'customerGroup' => ['nullable', 'string', 'in:'.implode(',', CustomerPricingGroup::values())],
            'active' => ['sometimes', 'boolean'],
            'firstOrderOnly' => ['sometimes', 'boolean'],
            'startsAt' => ['nullable', 'date'],
            'expiresAt' => ['nullable', 'date'],
            'minSubtotal' => ['nullable', 'numeric', 'gt:0'],
            'usageLimit' => ['nullable', 'integer', 'min:1'],
            'perUserLimit' => ['nullable', 'integer', 'min:1'],
            'internalNotes' => ['nullable', 'string', 'max:2000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
            'targets' => ['sometimes', 'array'],
            'targets.*.type' => ['required_with:targets', 'string', 'in:product,variant,category,brand,customer'],
            'targets.*.id' => ['required_with:targets', 'integer', 'min:1'],
            'targets.*.exclude' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $map = [
            'code' => 'code',
            'name' => 'name',
            'benefitType' => 'benefit_type',
            'percent' => 'percent',
            'amount' => 'amount',
            'cap' => 'cap',
            'promotionId' => 'promotion_id',
            'customerGroup' => 'customer_group',
            'firstOrderOnly' => 'first_order_only',
            'startsAt' => 'starts_at',
            'expiresAt' => 'expires_at',
            'minSubtotal' => 'min_subtotal',
            'usageLimit' => 'usage_limit',
            'perUserLimit' => 'per_user_limit',
            'internalNotes' => 'internal_notes',
            'expectedVersion' => 'expected_version',
        ];

        $out = [];

        foreach ($map as $wire => $domain) {
            if (array_key_exists($wire, $v)) {
                $out[$domain] = $v[$wire];
            }
        }

        if (array_key_exists('active', $v)) {
            $out['is_active'] = (bool) $v['active'];
        }

        return $out;
    }

    /**
     * @return list<array{type: string, id: int, exclude: bool}>|null
     */
    public function targets(): ?array
    {
        $raw = $this->validated('targets');

        if (! is_array($raw)) {
            return null;
        }

        return array_map(
            static fn (array $t): array => [
                'type' => (string) $t['type'],
                'id' => (int) $t['id'],
                'exclude' => (bool) ($t['exclude'] ?? false),
            ],
            $raw,
        );
    }
}
