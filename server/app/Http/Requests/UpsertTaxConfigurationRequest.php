<?php

namespace App\Http\Requests;

use App\Enums\TaxMode;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a tax configuration (Backend V5 §21 / §29).
 *
 * `rate` is a bounded decimal STRING (0 < rate ≤ 100, two places) — floats are
 * refused so the VAT percent is never corrupted by binary rounding. The
 * fail-closed single-active-default rule and the effective window are enforced
 * authoritatively in UpsertTaxConfiguration. Admin-only (taxConfig).
 */
final class UpsertTaxConfigurationRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('taxConfig') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('taxConfiguration') === null;

        return [
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:180'],
            'mode' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:'.implode(',', TaxMode::values())],
            'rate' => ['required', 'decimal:0,2', 'gt:0', 'lte:100'],
            'region' => ['nullable', 'string', 'max:80'],
            'isDefault' => ['sometimes', 'boolean'],
            'active' => ['sometimes', 'boolean'],
            'effectiveFrom' => [$isCreate ? 'required' : 'sometimes', 'date'],
            'effectiveTo' => ['nullable', 'date', 'after:effectiveFrom'],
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

        $map = [
            'name' => 'name',
            'mode' => 'mode',
            'rate' => 'rate',
            'region' => 'region',
            'effectiveFrom' => 'effective_from',
            'effectiveTo' => 'effective_to',
            'notes' => 'notes',
            'expectedVersion' => 'expected_version',
        ];

        foreach ($map as $wire => $domain) {
            if (array_key_exists($wire, $v)) {
                $out[$domain] = $v[$wire];
            }
        }

        if (array_key_exists('isDefault', $v)) {
            $out['is_default'] = (bool) $v['isDefault'];
        }
        if (array_key_exists('active', $v)) {
            $out['is_active'] = (bool) $v['active'];
        }

        return $out;
    }
}
