<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Reserve a coupon against a quote (Backend V5 §19).
 *
 * The redemption-boundary write prepared for V6 checkout: the caller supplies the
 * normalized code, the opaque quote public_id and a mandatory idempotency key so
 * a retried request replays the original reservation instead of double-holding
 * capacity (§19/§33). Coupon/quote resolution and ownership are enforced in the
 * controller + ReserveCoupon action; nothing here trusts the client's identity.
 */
final class CouponReserveRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Any authenticated customer may hold a coupon against their own quote.
        return $this->user() !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'code' => ['required', 'string', 'max:64'],
            'quoteId' => ['required', 'string', 'max:64', 'regex:/^[A-Za-z0-9_-]+$/'],
            'idempotencyKey' => ['required', 'string', 'max:120', 'regex:/^[A-Za-z0-9._\-:]+$/'],
        ];
    }

    public function code(): string
    {
        return (string) $this->validated('code');
    }

    public function quoteId(): string
    {
        return (string) $this->validated('quoteId');
    }

    public function idempotencyKey(): string
    {
        return (string) $this->validated('idempotencyKey');
    }
}
