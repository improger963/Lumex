<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Create a financial period (Backend V8 §34 / §61). Business dates are inclusive;
 * the controller additionally rejects any overlap with an existing period so the
 * FinanceEngine's fail-closed period resolution stays unambiguous (§34).
 */
final class FinancialPeriodRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('period') === null;
        $id = $isCreate ? null : $this->route('period')->id;

        return [
            'code' => [
                $isCreate ? 'required' : 'sometimes',
                'string', 'max:24', 'regex:/^[A-Za-z0-9.\-]+$/',
                Rule::unique('financial_periods', 'code')->ignore($id),
            ],
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:120'],
            'startsAt' => [$isCreate ? 'required' : 'sometimes', 'date'],
            'endsAt' => [$isCreate ? 'required' : 'sometimes', 'date', 'after_or_equal:startsAt'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
