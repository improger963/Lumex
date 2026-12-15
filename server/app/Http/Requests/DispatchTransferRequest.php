<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Dispatch an approved transfer (V4 §12). `lines` is an optional
 * itemId => qty map; omitted lines dispatch their full requested quantity.
 * Over-dispatch and warehouse legality are enforced in DispatchTransfer.
 */
final class DispatchTransferRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'lines' => ['sometimes', 'array'],
            'lines.*' => ['numeric', 'gt:0'],
            'expectedVersion' => ['sometimes', 'integer', 'min:0'],
        ];
    }

    /** @return array{lines?: array<int|string, string>, version?: ?int} */
    public function payload(): array
    {
        $data = array_filter($this->validated(), fn ($v) => $v !== null);
        if (isset($data['expectedVersion'])) {
            $data['version'] = (int) $data['expectedVersion'];
            unset($data['expectedVersion']);
        }

        return $data;
    }
}
