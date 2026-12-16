<?php

namespace App\Http\Requests;

use App\Enums\CustomerPricingGroup;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a volume price tier (Backend V5 §10 / §29).
 *
 * Quantity bounds are decimal STRINGS (bcmath ladder, never floats). Exactly one
 * of percent|unitPrice defines the benefit; the explicit-null-vs-absent
 * distinction the Action relies on (BENEFIT_EXCLUSIVE §10) is preserved by only
 * forwarding keys the caller actually sent. Overlap is refused in UpsertVolumeTier.
 */
final class UpsertVolumeTierRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('priceLists') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('tier') === null;

        return [
            'priceListId' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:1'],
            'sellableType' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:product,variant'],
            'sellableId' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:1'],
            'minQty' => ['required', 'numeric', 'gt:0', 'lte:1000000'],
            'maxQty' => ['nullable', 'numeric', 'gt:0', 'lte:1000000', 'gte:minQty'],
            'percent' => ['nullable', 'integer', 'min:1', 'max:100'],
            'unitPrice' => ['nullable', 'numeric', 'gt:0'],
            'customerGroup' => ['nullable', 'string', 'in:'.implode(',', CustomerPricingGroup::values())],
            'active' => ['sometimes', 'boolean'],
            'validFrom' => ['nullable', 'date'],
            'validTo' => ['nullable', 'date', 'after:validFrom'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $map = [
            'priceListId' => 'price_list_id',
            'sellableType' => 'sellable_type',
            'sellableId' => 'sellable_id',
            'minQty' => 'min_qty',
            'maxQty' => 'max_qty',
            'percent' => 'percent',
            'unitPrice' => 'unit_price',
            'customerGroup' => 'customer_group',
            'validFrom' => 'valid_from',
            'validTo' => 'valid_to',
            'expectedVersion' => 'expected_version',
        ];

        $out = [];

        // Preserve explicit nulls for the XOR-benefit keys; drop untouched keys.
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
}
