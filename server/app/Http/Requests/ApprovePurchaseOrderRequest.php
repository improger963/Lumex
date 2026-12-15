<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Approve a submitted purchase order (V4 §16). Approval is gated by the
 * `purchases.manage` capability (§24) and is where the FX rate is pinned; the
 * rate format and positivity are validated in ApprovePurchaseOrder.
 */
final class ApprovePurchaseOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('purchases.manage') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'exchangeRate' => ['sometimes', 'nullable', 'string', 'regex:/^\d{1,6}(\.\d{1,6})?$/'],
            'expectedVersion' => ['sometimes', 'integer', 'min:0'],
        ];
    }
}
