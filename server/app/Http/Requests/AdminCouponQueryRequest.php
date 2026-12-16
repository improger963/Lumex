<?php

namespace App\Http\Requests;

use App\Enums\CouponBenefitType;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin coupon directory query (Backend V5 §18 / §29).
 *
 * Filters by lifecycle, benefit taxonomy and code/name text with a stable sort.
 * Only presentation concerns — every eligibility decision is made by the engine,
 * never by what this listing happens to show.
 */
final class AdminCouponQueryRequest extends FormRequest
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
        return [
            'q' => ['nullable', 'string', 'max:190'],
            'active' => ['nullable', 'boolean'],
            'benefitType' => ['nullable', 'string', 'in:'.implode(',', CouponBenefitType::values())],
            'sort' => ['nullable', 'string', 'in:newest,oldest,code,updated'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
