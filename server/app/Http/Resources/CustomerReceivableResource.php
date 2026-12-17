<?php

namespace App\Http\Resources;

use App\Models\CustomerReceivable;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Customer receivable projection (Backend V8.2 §05 / §33). Exact integer minor-unit
 * recognition + settlement marks. Amounts are operational indices; the authoritative
 * balance lives in the posted journal. Confidentiality: only order id / customer id /
 * monetary marks are exposed — no PII beyond references.
 *
 * @mixin CustomerReceivable
 */
final class CustomerReceivableResource extends JsonResource
{
    public function __construct(
        CustomerReceivable $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var CustomerReceivable $r */
        $r = $this->resource;

        $row = [
            'id' => (string) $r->id,
            'uuid' => $r->uuid,
            'orderId' => (string) $r->order_id,
            'orderNumber' => $r->order_number,
            'customerId' => $r->customer_id !== null ? (string) $r->customer_id : null,
            'currency' => $r->currency,
            'recognizedMinor' => (int) $r->recognized_minor,
            'outstandingMinor' => $r->outstandingMinor(),
            'advancedMinor' => (int) $r->advanced_minor,
            'allocatedMinor' => (int) $r->allocated_minor,
            'availableAdvanceMinor' => $r->availableAdvanceMinor(),
            'status' => $r->status?->value,
            'statusLabel' => $r->status?->label(),
            'version' => (int) $r->version,
        ];

        if ($this->detail) {
            $row['merchandiseMinor'] = (int) $r->merchandise_minor;
            $row['deliveryMinor'] = (int) $r->delivery_minor;
            $row['taxMinor'] = (int) $r->tax_minor;
            $row['cogsMinor'] = (int) $r->cogs_minor;
            $row['dueOn'] = $r->due_on?->toIso8601String();
            $row['createdAt'] = $r->created_at?->toIso8601String();
            $row['updatedAt'] = $r->updated_at?->toIso8601String();
        }

        return $row;
    }
}
