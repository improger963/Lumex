<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Saves the owner's cost / tax / margin inputs (real-backend parity tranche).
 *
 * These numbers drive every profit KPI, so the shape is bounded here and the values
 * are clamped in StoreSettingsService::normalizeFinance() — a rate outside 0-100 or a
 * negative monthly budget is refused, and anything merely implausible is trimmed to
 * the documented range rather than stored as typed.
 *
 * Permission: `finance`, not `settings`. The accountant who owns the cost sheet is not
 * the operator who edits the storefront's tagline (§15 capability split).
 */
final class UpdateFinanceSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /**
     * @return list<string>
     */
    public function allowedKeys(): array
    {
        return [
            'taxMode', 'vatRate', 'turnoverTaxRate', 'shippingCostToUs', 'packagingCostPerOrder',
            'paymentFeePercent', 'acquisitionCostMode', 'acquisitionCostPerOrder', 'monthlyAdSpend',
            'fixedMonthlyCosts', 'targetMarginPercent', 'minProductMarginPercent',
            'returnsAllowancePercent', 'updatedAt',
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $percent = ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'];
        $amount = ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1000000000'];

        return [
            'taxMode' => ['sometimes', 'string', 'in:vat,turnover,none'],
            'vatRate' => $percent,
            'turnoverTaxRate' => $percent,
            'shippingCostToUs' => ['sometimes', 'array'],
            'shippingCostToUs.*' => $amount,
            'packagingCostPerOrder' => $amount,
            'paymentFeePercent' => ['sometimes', 'array'],
            'paymentFeePercent.*' => $percent,
            'acquisitionCostMode' => ['sometimes', 'string', 'in:per_order,monthly'],
            'acquisitionCostPerOrder' => $amount,
            'monthlyAdSpend' => $amount,
            'fixedMonthlyCosts' => ['sometimes', 'array'],
            'fixedMonthlyCosts.*.id' => ['required_with:fixedMonthlyCosts', 'string', 'max:64'],
            'fixedMonthlyCosts.*.name' => ['required_with:fixedMonthlyCosts', 'array'],
            'fixedMonthlyCosts.*.amount' => ['required_with:fixedMonthlyCosts', 'numeric', 'min:0'],
            'targetMarginPercent' => $percent,
            'minProductMarginPercent' => $percent,
            'returnsAllowancePercent' => $percent,
            'updatedAt' => ['sometimes', 'nullable', 'string', 'max:40'],
        ];
    }

    /**
     * @param  Validator  $validator
     */
    public function withValidator($validator): void
    {
        $validator->after(function ($validator): void {
            $unknown = array_values(array_diff(array_keys($this->all()), $this->allowedKeys()));

            if ($unknown !== []) {
                $validator->errors()->add('finance', 'Unknown finance setting: '.implode(', ', $unknown));
            }
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $payload = $this->all();
        unset($payload['updatedAt']);

        return $payload;
    }
}
