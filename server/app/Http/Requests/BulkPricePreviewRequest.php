<?php

namespace App\Http\Requests;

use App\Enums\PriceBulkOperationMode;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Bulk price preview request (Backend V5 §30 / §29).
 *
 * Declares WHAT to change and by HOW MUCH, never a resulting price: the engine
 * computes each proposed unit price server-side. `sellables` carries the explicit
 * pairs for the `sellables` scope; category/brand/price_list use `scopeId`. The
 * payload maps the camelCase wire onto the Action's snake_case keys.
 */
final class BulkPricePreviewRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('bulkPrices') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'mode' => ['required', 'string', Rule::in(array_column(PriceBulkOperationMode::cases(), 'value'))],
            'scopeType' => ['required', 'string', Rule::in(['sellables', 'category', 'brand', 'price_list'])],
            'scopeId' => ['nullable', 'integer', 'min:1'],
            'operandValue' => ['nullable', 'numeric', 'between:-1000000,1000000'],
            'sellables' => ['sometimes', 'array', 'min:1', 'max:'.config('lumex.pricing.max_quote_lines', 100)],
            'sellables.*.type' => ['required_with:sellables', 'string', 'in:product,variant'],
            'sellables.*.id' => ['required_with:sellables', 'integer', 'min:1'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();

        $sellables = null;
        if (isset($v['sellables'])) {
            $sellables = array_map(
                static fn (array $s): array => ['type' => (string) $s['type'], 'id' => (int) $s['id']],
                (array) $v['sellables'],
            );
        }

        return array_filter([
            'mode' => $v['mode'],
            'scope_type' => $v['scopeType'],
            'scope_id' => $v['scopeId'] ?? null,
            'operand_value' => $v['operandValue'] ?? null,
            'sellables' => $sellables,
            'notes' => $v['notes'] ?? null,
        ], static fn ($value): bool => $value !== null);
    }
}
