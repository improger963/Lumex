<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Public coupon validation (Backend V5 §18 / §28).
 *
 * The client may send its current cart lines so the server recomputes the
 * subtotal authoritatively — a client-supplied subtotal is never trusted. When
 * lines are absent the endpoint still reports eligibility against the bare code
 * (window / usage / group), leaving the money decision to the quote call. No
 * customer identity is read from the body (§28).
 */
final class CouponValidateRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'code' => ['required', 'string', 'max:64'],
            'lines' => ['sometimes', 'array', 'min:1', 'max:'.config('lumex.pricing.max_quote_lines', 100)],
            'lines.*.type' => ['required_with:lines', 'string', 'in:product,variant'],
            'lines.*.id' => ['required_with:lines', 'integer', 'min:1'],
            'lines.*.qty' => ['nullable', 'numeric', 'gt:0', 'lte:100000'],
        ];
    }

    public function code(): string
    {
        return (string) $this->validated('code');
    }

    /**
     * @return list<array{type: string, id: int, qty: string}>|null
     */
    public function lines(): ?array
    {
        $raw = $this->validated('lines');

        if (! is_array($raw)) {
            return null;
        }

        return array_map(
            static fn (array $l): array => [
                'type' => (string) $l['type'],
                'id' => (int) $l['id'],
                'qty' => (string) ($l['qty'] ?? '1'),
            ],
            $raw,
        );
    }
}
