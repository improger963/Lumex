<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Price history query (Backend V5 §25 / §29).
 *
 * Read-only, append-only trail — this request only filters/paginates. Cost is
 * never a dimension here (history stores selling prices only). Sellable pair,
 * product, source taxonomy and an effective-time window narrow the trail.
 */
final class PriceHistoryQueryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('pricingHistory') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'sellableType' => ['nullable', 'string', 'in:product,variant'],
            'sellableId' => ['nullable', 'integer', 'min:1'],
            'productId' => ['nullable', 'integer', 'min:1'],
            'source' => ['nullable', 'string', 'in:manual,bulk,import,price_list,api'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after:from'],
            'sort' => ['nullable', 'string', 'in:newest,oldest'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
