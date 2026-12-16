<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Administrative pricing preview (Backend V5 §26 / §29).
 *
 * Runs the real engine through the same path as a customer quote but never
 * persists a quote, reserves a coupon or touches inventory (§26 side-effect
 * free). The caller may evaluate as a specific customer and/or at a future
 * instant — that impersonation-for-preview power is exactly why this is
 * capability-gated, and why it reuses PricingContext.bypassVisibility rather
 * than faking eligibility client-side.
 */
final class PricingPreviewRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        if ($user === null) {
            return false;
        }

        return $user->canPermission('priceLists')
            || $user->canPermission('discounts')
            || $user->canPermission('customerPricing');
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
            'asOf' => ['nullable', 'date'],
            'customerUserId' => ['nullable', 'integer', 'min:1'],
        ];
    }

    /**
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

    public function asOf(): ?string
    {
        $at = $this->validated('asOf');

        return is_string($at) && $at !== '' ? $at : null;
    }

    public function customerUserId(): ?int
    {
        $id = $this->validated('customerUserId');

        return $id !== null ? (int) $id : null;
    }
}
