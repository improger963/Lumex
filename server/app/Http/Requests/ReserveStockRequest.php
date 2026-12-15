<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Manual stock reservation (V4 §11 / §22). The admin holds a quantity against a
 * specific warehouse for a pickup or hold-back; the TTL is clamped server-side
 * inside ReserveStock and the reference pair (type/id) records why. Release and
 * consumption remain action-enforced transitions, never free-form edits.
 */
final class ReserveStockRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'warehouseId' => ['required', 'integer', 'min:1'],
            'sellableType' => ['required', 'string', 'in:product,variant'],
            'sellableId' => ['required', 'integer', 'min:1'],
            'quantity' => ['required', 'numeric', 'gt:0'],
            'expiresInSeconds' => ['sometimes', 'integer', 'min:60', 'max:86400'],
            'referenceType' => ['sometimes', 'string', 'max:40'],
            'referenceId' => ['sometimes', 'nullable', 'string', 'max:64'],
            'idempotencyKey' => ['sometimes', 'nullable', 'string', 'max:128'],
        ];
    }
}
