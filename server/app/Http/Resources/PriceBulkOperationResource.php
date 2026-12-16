<?php

namespace App\Http\Resources;

use App\Domain\Money;
use App\Models\PriceBulkOperation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Bulk price operation projection (Backend V5 §30 / §29).
 *
 * Renders the preview → confirm lifecycle: mode, scope, counts and (when loaded)
 * the per-sellable previous → proposed diff so an operator confirms a real change
 * set. Confidential `notes` / `created_by` stay model-hidden. Money renders AMD
 * major at the boundary.
 *
 * @mixin PriceBulkOperation
 */
final class PriceBulkOperationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var PriceBulkOperation $op */
        $op = $this->resource;

        return [
            'id' => (string) $op->id,
            'reference' => $op->reference,
            'mode' => $op->mode?->value,
            'scopeType' => $op->scope_type,
            'scopeId' => $op->scope_id === null ? null : (string) $op->scope_id,
            'priceListId' => $op->price_list_id === null ? null : (string) $op->price_list_id,
            'operandValue' => $op->operand_value === null ? null : (float) $op->operand_value,
            'currency' => $op->currency,
            'status' => $op->status?->value,
            'previewCount' => (int) $op->preview_count,
            'appliedCount' => (int) $op->applied_count,
            'skippedCount' => (int) $op->skipped_count,
            'failedCount' => (int) $op->failed_count,
            'summary' => $op->summary,
            'previewedAt' => $op->previewed_at?->toIso8601String(),
            'confirmedAt' => $op->confirmed_at?->toIso8601String(),
            'finishedAt' => $op->finished_at?->toIso8601String(),
            'items' => $op->relationLoaded('items')
                ? $op->items->map(fn ($it): array => [
                    'sellableType' => $it->sellable_type,
                    'sellableId' => (string) $it->sellable_id,
                    'previousUnitPrice' => $it->previous_unit_price_minor === null
                        ? null
                        : (float) Money::fromMinorUnits((int) $it->previous_unit_price_minor)->toString(),
                    'proposedUnitPrice' => (float) Money::fromMinorUnits((int) $it->proposed_unit_price_minor)->toString(),
                    'status' => $it->status,
                    'skipReason' => $it->skip_reason,
                ])->all()
                : null,
        ];
    }
}
