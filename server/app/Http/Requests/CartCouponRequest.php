<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Attach or detach a coupon code on the live cart (Backend V6 §09/§25). Setting
 * a code only VALIDATES eligibility during quotation — consumption happens
 * atomically at placement, and never for a guest (§25). Null/empty detaches.
 */
final class CartCouponRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'code' => ['present', 'nullable', 'string', 'max:64'],
        ];
    }
}
