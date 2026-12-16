<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public pricing quote (Backend V5 §22 / §28).
 *
 * Accepts ONLY the cart lines and an optional coupon code — never a customer
 * identity, tier or claimed discount (§03/§28). The buyer is resolved from the
 * authenticated session in the controller; an unauthenticated caller is priced
 * as a guest. Line quantity is a decimal string so the bcmath quantity ladder
 * (§10) stays exact; `id` is the sellable id paired with `type` (product|variant).
 */
final class PricingQuoteRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Public quotation — identity is taken from the session, not the body.
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'lines' => ['required', 'array', 'min:1', 'max:'.config('lumex.pricing.max_quote_lines', 100)],
            'lines.*.type' => ['required', 'string', 'in:product,variant'],
            'lines.*.id' => ['required', 'integer', 'min:1'],
            'lines.*.qty' => ['nullable', 'numeric', 'gt:0', 'lte:100000'],
            'couponCode' => ['nullable', 'string', 'max:64'],
            'idempotencyKey' => ['nullable', 'string', 'max:120', 'regex:/^[A-Za-z0-9._\-:]+$/'],
        ];
    }

    /**
     * Engine-ready lines: [{type, id, qty}] with qty normalised to a decimal string.
     *
     * @return list<array{type: string, id: int, qty: string}>
     */
    public function lines(): array
    {
        return array_map(
            static fn (array $l): array => [
                'type' => (string) $l['type'],
                'id' => (int) $l['id'],
                'qty' => (string) ($l['qty'] ?? '1'),
            ],
            (array) $this->validated('lines'),
        );
    }

    public function couponCode(): ?string
    {
        $code = $this->validated('couponCode');

        return is_string($code) && trim($code) !== '' ? trim($code) : null;
    }

    public function idempotencyKey(): ?string
    {
        $key = $this->validated('idempotencyKey');

        return is_string($key) && $key !== '' ? $key : null;
    }
}
