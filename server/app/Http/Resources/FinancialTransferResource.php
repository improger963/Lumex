<?php

namespace App\Http\Resources;

use App\Models\FinancialTransfer;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin FinancialTransfer
 */
class FinancialTransferResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;

        return [
            'id' => $row->id,
            'uuid' => $row->uuid,
            'transfer_number' => $row->transfer_number,
            'amount_minor' => (int) $row->amount_minor,
            'currency' => $row->currency,
            'occurred_at' => optional($row->occurred_at)->format('Y-m-d'),
            'notes' => $row->notes,
            'status' => $row->status,
            'from_account' => $row->relationLoaded('fromAccount') && $row->fromAccount ? [
                'id' => $row->fromAccount->id,
                'code' => $row->fromAccount->code,
                'kind' => $row->fromAccount->kind,
            ] : null,
            'to_account' => $row->relationLoaded('toAccount') && $row->toAccount ? [
                'id' => $row->toAccount->id,
                'code' => $row->toAccount->code,
                'kind' => $row->toAccount->kind,
            ] : null,
            'created_by' => $row->created_by,
            'posted_by' => $row->posted_by,
            'posted_at' => optional($row->posted_at)->toIso8601String(),
            'created_at' => optional($row->created_at)->toIso8601String(),
        ];
    }
}
