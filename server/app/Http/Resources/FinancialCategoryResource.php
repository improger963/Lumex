<?php

namespace App\Http\Resources;

use App\Models\FinancialCategory;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin FinancialCategory
 */
class FinancialCategoryResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;
        $lang = app()->getLocale();
        $name = match ($lang) {
            'hy' => $row->name_hy ?: $row->name_en,
            'ru' => $row->name_ru ?: $row->name_en,
            default => $row->name_en,
        };

        return [
            'id' => $row->id,
            'uuid' => $row->uuid,
            'code' => $row->code,
            'kind' => $row->kind->value,
            'name' => $name,
            'name_en' => $row->name_en,
            'name_hy' => $row->name_hy,
            'name_ru' => $row->name_ru,
            'ledger_account_id' => $row->ledger_account_id,
            'is_system' => (bool) $row->is_system,
            'is_active' => (bool) $row->is_active,
            'sort_order' => (int) $row->sort_order,
        ];
    }
}
