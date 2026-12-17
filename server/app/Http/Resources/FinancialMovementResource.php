<?php

namespace App\Http\Resources;

use App\Models\FinancialMovement;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin FinancialMovement
 */
class FinancialMovementResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;

        return [
            'id' => $row->id,
            'uuid' => $row->uuid,
            'movement_number' => $row->movement_number,
            'direction' => $row->direction,
            'amount_minor' => (int) $row->amount_minor,
            'currency' => $row->currency,
            'occurred_at' => optional($row->occurred_at)->format('Y-m-d'),
            'counterparty' => $row->counterparty,
            'notes' => $row->notes,
            'status' => $row->status,
            'category' => $row->relationLoaded('category') && $row->category ? [
                'id' => $row->category->id,
                'code' => $row->category->code,
                'kind' => $row->category->kind->value,
                'name_en' => $row->category->name_en,
            ] : null,
            'account' => $row->relationLoaded('account') && $row->account ? [
                'id' => $row->account->id,
                'code' => $row->account->code,
                'kind' => $row->account->kind,
            ] : null,
            'recorded_by' => $row->recorded_by,
            'voided_at' => optional($row->voided_at)->toIso8601String(),
            'created_at' => optional($row->created_at)->toIso8601String(),
        ];
    }
}
