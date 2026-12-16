<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record a base selling price for one sellable (Backend V5 §06 / §25 / §29).
 *
 * The sellable pair comes from the route; the body is only the new price (AMD
 * major) plus an optional reason/effective time. RecordBasePrice refuses zero or
 * negative prices (§06 — a base price is recorded, never invented), writes the
 * append-only history row and bumps the pricing revision; cost price is NOT
 * touched here (selling prices only).
 */
final class RecordBasePriceRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'price' => ['required', 'numeric', 'gt:0'],
            'reason' => ['nullable', 'string', 'max:200'],
            'effectiveAt' => ['nullable', 'date'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $out = ['price' => $v['price']];

        if (array_key_exists('reason', $v)) {
            $out['reason'] = $v['reason'];
        }
        if (array_key_exists('effectiveAt', $v)) {
            $out['effective_at'] = $v['effectiveAt'];
        }

        return $out;
    }
}
