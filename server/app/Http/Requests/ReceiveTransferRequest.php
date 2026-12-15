<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record receipt against a dispatched transfer (V4 §12). `lines` is an
 * itemId => qty map; receiving more than was dispatched is refused in
 * ReceiveTransfer. Costs ride the dispatch snapshot, never a client value.
 */
final class ReceiveTransferRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'lines' => ['required', 'array', 'min:1'],
            'lines.*' => ['numeric', 'gt:0'],
            'idempotencyKey' => ['nullable', 'string', 'max:128'],
            'expectedVersion' => ['sometimes', 'integer', 'min:0'],
        ];
    }

    /** @return array{lines: array<int|string, string>, idempotencyKey?: ?string, version?: ?int} */
    public function payload(): array
    {
        $data = $this->validated();
        if (isset($data['expectedVersion'])) {
            $data['version'] = (int) $data['expectedVersion'];
            unset($data['expectedVersion']);
        }

        return $data;
    }
}
