<?php

namespace App\Http\Requests;

/**
 * Edit a saved address (Backend V6 §10). Partial update — only present fields
 * are written; `expectedVersion` fences concurrent edits the same way order
 * mutations do. Ownership is enforced again inside AddressActions (§36).
 */
final class UpdateAddressRequest extends StoreAddressRequest
{
    /** @return array<string, mixed> */
    public function rules(): array
    {
        return parent::rules() + [
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
