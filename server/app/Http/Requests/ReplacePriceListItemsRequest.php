<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Whole-set price-list item replacement (Backend V5 §07 / §29).
 *
 * The endpoint replaces the priced set atomically — a partial diff would let a
 * concurrent editor's rows slip through — so an empty array legitimately clears
 * the list. Prices arrive AMD major (money boundary), the Action converts via
 * MoneyParser and refuses zero (§06). Sellable pair + duplicate checks live in
 * ReplacePriceListItems.
 */
final class ReplacePriceListItemsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('priceLists') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'items' => ['present', 'array'],
            'items.*.type' => ['required', 'string', 'in:product,variant'],
            'items.*.id' => ['required', 'integer', 'min:1'],
            'items.*.price' => ['required', 'numeric', 'gt:0'],
            'items.*.validFrom' => ['nullable', 'date'],
            'items.*.validTo' => ['nullable', 'date'],
            'items.*.note' => ['nullable', 'string', 'max:500'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function items(): array
    {
        return array_map(
            static fn (array $it): array => array_filter([
                'type' => (string) $it['type'],
                'id' => (int) $it['id'],
                'price' => $it['price'],
                'valid_from' => $it['validFrom'] ?? null,
                'valid_to' => $it['validTo'] ?? null,
                'note' => $it['note'] ?? null,
            ], static fn ($v): bool => $v !== null),
            (array) $this->validated('items'),
        );
    }

    public function expectedVersion(): mixed
    {
        return $this->validated('expectedVersion');
    }
}
