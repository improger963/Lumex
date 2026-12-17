<?php

namespace App\Http\Resources;

use App\Models\RefundAllocation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Refund allocation projection (V7 §38). Item-level breakdown of a refund:
 * unit price × returned quantity plus proportional commercial allocations,
 * all derived from the immutable order snapshot. Deterministic remainder
 * allocation makes over-refunding impossible to hide.
 *
 * @mixin RefundAllocation
 */
final class RefundAllocationResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var RefundAllocation $a */
        $a = $this->resource;

        return [
            'id' => (string) $a->id,
            'orderItemId' => (string) $a->order_item_id,
            'sku' => $a->orderItem?->sku,
            'quantity' => (string) $a->quantity,
            'unitBaseMinor' => $a->unit_base_minor,
            'unitAppliedMinor' => $a->unit_applied_minor,
            'lineDiscountMinor' => $a->line_discount_minor,
            'cartAllocationMinor' => $a->cart_allocation_minor,
            'taxAllocMinor' => $a->tax_alloc_minor,
            'lineTotalMinor' => $a->line_total_minor,
        ];
    }
}
