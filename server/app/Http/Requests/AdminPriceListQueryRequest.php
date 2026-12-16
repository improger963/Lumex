<?php

namespace App\Http\Requests;

use App\Enums\PriceListType;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin price-list directory query (Backend V5 §07 / §29).
 *
 * Filter by type and active flag, free text over code/name, stable sort. Drafts
 * and retired lists are included by default (unlike the public catalog) so the
 * editor sees the full configuration surface.
 */
final class AdminPriceListQueryRequest extends FormRequest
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
            'q' => ['nullable', 'string', 'max:190'],
            'type' => ['nullable', 'string', 'in:'.implode(',', PriceListType::values())],
            'active' => ['nullable', 'boolean'],
            'sort' => ['nullable', 'string', 'in:newest,oldest,priority,code,updated'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
