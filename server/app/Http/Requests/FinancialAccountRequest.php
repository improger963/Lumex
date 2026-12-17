<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Create/update a settlement (financial) account (Backend V8 §22 / §61). Each
 * account links to a chart-of-accounts ledger row so its balance stays derived;
 * confidential bank identifiers are accepted here but never echoed to a
 * non-privileged projection.
 */
final class FinancialAccountRequest extends FormRequest
{
    private const KINDS = ['cash', 'bank', 'provider_clearing', 'other'];

    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('financialAccount') === null;
        $id = $isCreate ? null : $this->route('financialAccount')->id;

        return [
            'code' => [
                $isCreate ? 'required' : 'sometimes',
                'string', 'max:40', 'regex:/^[A-Za-z0-9.\-]+$/',
                Rule::unique('financial_accounts', 'code')->ignore($id),
            ],
            'nameEn' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:160'],
            'nameHy' => ['sometimes', 'nullable', 'string', 'max:160'],
            'nameRu' => ['sometimes', 'nullable', 'string', 'max:160'],
            'kind' => [$isCreate ? 'required' : 'sometimes', Rule::in(self::KINDS)],
            'currency' => ['sometimes', 'string', 'size:3'],
            'ledgerAccountId' => ['sometimes', 'nullable', 'integer', Rule::exists('chart_of_accounts', 'id')],
            'provider' => ['sometimes', 'nullable', 'string', 'max:60'],
            'bankReference' => ['sometimes', 'nullable', 'string', 'max:120'],
            'accountHolder' => ['sometimes', 'nullable', 'string', 'max:160'],
            'warehouseId' => ['sometimes', 'nullable', 'integer', Rule::exists('warehouses', 'id')],
            'isActive' => ['sometimes', 'boolean'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
