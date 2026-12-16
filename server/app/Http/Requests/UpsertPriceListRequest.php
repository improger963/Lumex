<?php

namespace App\Http\Requests;

use App\Enums\PriceListType;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a price list (Backend V5 §07 / §29).
 *
 * Validates the camelCase admin wire and hands the Action its snake_case input
 * via payload(). Code shape and window sanity are re-checked authoritatively in
 * UpsertPriceList — the rules here only pre-shape the request so obviously
 * invalid payloads never reach the transactional layer.
 */
final class UpsertPriceListRequest extends FormRequest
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
        $isCreate = $this->route('priceList') === null;

        return [
            'code' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:32', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/'],
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:180'],
            'type' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:'.implode(',', PriceListType::values())],
            'priority' => ['sometimes', 'integer', 'min:1', 'max:1000000'],
            'active' => ['sometimes', 'boolean'],
            'validFrom' => ['nullable', 'date'],
            'validTo' => ['nullable', 'date', 'after:validFrom'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $out = [];

        foreach (['code', 'name', 'type', 'notes'] as $k) {
            if (array_key_exists($k, $v)) {
                $out[$k] = $v[$k];
            }
        }

        if (array_key_exists('priority', $v)) {
            $out['priority'] = (int) $v['priority'];
        }
        if (array_key_exists('active', $v)) {
            $out['is_active'] = (bool) $v['active'];
        }
        if (array_key_exists('validFrom', $v)) {
            $out['valid_from'] = $v['validFrom'];
        }
        if (array_key_exists('validTo', $v)) {
            $out['valid_to'] = $v['validTo'];
        }
        if (array_key_exists('expectedVersion', $v)) {
            $out['expected_version'] = (int) $v['expectedVersion'];
        }

        return $out;
    }
}
