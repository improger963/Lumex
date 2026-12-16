<?php

namespace App\Http\Requests;

use App\Enums\PromotionStatus;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Admin promotion directory query (Backend V5 §12–§17 / §29).
 *
 * Powers the unified Admin promotions screen (§37): filter by stored lifecycle,
 * daily-offer flag and free text (reference/title), with a stable sort. Only
 * shape is validated here; the effective-status derivation stays in the model so
 * the list never reports a state the engine would price differently (§17).
 */
final class AdminPromotionQueryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('discounts') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'q' => ['nullable', 'string', 'max:190'],
            'status' => ['nullable', 'string', 'in:'.implode(',', PromotionStatus::values())],
            'dailyOffer' => ['nullable', 'boolean'],
            'active' => ['nullable', 'boolean'],
            'sort' => ['nullable', 'string', 'in:newest,oldest,priority,priority_desc,window,updated'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
