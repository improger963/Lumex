<?php

namespace App\Http\Resources;

use App\Models\ReturnItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Return line projection (V7 §34). Requested vs approved vs received quantities
 * tell the whole eligibility story; the order item summary is snapshot data,
 * never current catalog prices (§32).
 *
 * @mixin ReturnItem
 */
final class ReturnItemResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var ReturnItem $i */
        $i = $this->resource;

        return [
            'id' => (string) $i->id,
            'orderItemId' => (string) $i->order_item_id,
            'requestedQty' => (string) $i->requested_qty,
            'approvedQty' => (string) $i->approved_qty,
            'receivedQty' => (string) $i->received_qty,
            'sku' => $i->orderItem?->sku,
            'productName' => $i->orderItem?->name_hy,
            'lineTotalMinor' => $i->orderItem?->line_total_minor,
        ];
    }
}
