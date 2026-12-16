<?php

namespace App\Http\Requests;

use App\Enums\CustomerPricingGroup;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Assign a commercial tier to a customer (Backend V5 §08 / §29).
 *
 * The target customer is a route id, never a body field, and the group is one of
 * the server's own classifications (§08 — a client can never declare itself
 * wholesale/VIP). A customer-specific price list may be attached; the Action
 * enforces the one-active-per-customer rule and the LIST_TYPE_MISMATCH guard.
 */
final class AssignCustomerPricingRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('customerPricing') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'group' => ['required', 'string', 'in:'.implode(',', CustomerPricingGroup::values())],
            'priceListId' => ['nullable', 'integer', 'min:1'],
            'expiresAt' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $out = ['group' => $v['group']];

        foreach (['priceListId' => 'price_list_id', 'expiresAt' => 'expires_at', 'notes' => 'notes'] as $wire => $domain) {
            if (array_key_exists($wire, $v)) {
                $out[$domain] = $v[$wire];
            }
        }

        return $out;
    }
}
