<?php

namespace App\Http\Requests;

use App\Enums\OrderSource;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Shared validation for the staff manual-order workspace (§35). The payload is
 * the SAME shape the quote and the commit carry, so a quote and its eventual
 * placement are always validated identically. Money, stock, price and coupon
 * eligibility are never trusted from here — they are re-derived by the engines;
 * this request only checks the shape and the enum membership of the fields the
 * engines consume by name.
 */
class ManualOrderQuoteRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.productId' => ['required', 'integer', 'min:1'],
            'items.*.variantId' => ['nullable', 'integer', 'min:1'],
            'items.*.qty' => ['required', 'numeric', 'min:0.001'],

            'customer' => ['required', 'array'],
            'customer.name' => ['required', 'string', 'max:120'],
            'customer.phone' => ['required', 'string', 'max:40'],
            'customer.email' => ['nullable', 'string', 'max:120'],

            // A coupon is redeemed against a customer identity (§25); typing a
            // code without a customer can never consume it, so it is rejected up
            // front rather than silently dropped at quote time.
            'customerId' => ['nullable', 'integer', 'min:1', Rule::requiredIf(fn () => filled($this->input('couponCode')))],
            'source' => ['nullable', Rule::enum(OrderSource::class)],

            'shipping' => ['required', 'array'],
            'shipping.region' => ['required', 'string', 'max:80'],
            'shipping.city' => ['required', 'string', 'max:80'],
            'shipping.address' => ['required', 'string', 'max:255'],
            'shipping.method' => ['required', 'string', 'max:64'],

            'payment' => ['required', 'string', 'max:64'],
            'couponCode' => ['nullable', 'string', 'max:64'],
            'internalNote' => ['nullable', 'string', 'max:1000'],
        ];
    }

    /** @return array<int, string> */
    public function messages(): array
    {
        return [
            'customerId.required' => __('checkout.errors.COUPON_AUTH_REQUIRED'),
        ];
    }
}
