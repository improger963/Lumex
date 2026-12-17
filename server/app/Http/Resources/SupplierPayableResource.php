<?php

namespace App\Http\Resources;

use App\Models\SupplierPayable;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin SupplierPayable */
final class SupplierPayableResource extends JsonResource
{
    public function __construct(
        SupplierPayable $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var SupplierPayable $p */
        $p = $this->resource;

        $row = [
            'id' => (string) $p->id,
            'uuid' => $p->uuid,
            'supplierId' => (string) $p->supplier_id,
            'supplierName' => $p->supplier?->name,
            'invoiceId' => (string) $p->supplier_invoice_id,
            'currency' => $p->currency,
            'obligatedMinor' => (int) $p->obligated_minor,
            'settledMinor' => (int) $p->settled_minor,
            'outstandingMinor' => $p->outstandingMinor(),
            'dueDate' => $p->due_date?->toDateString(),
            'isOverdue' => $p->isOverdue(),
            'status' => $p->status?->value,
            'statusLabel' => $p->status?->label(),
            'version' => (int) $p->version,
        ];

        if ($this->detail) {
            $row['createdAt'] = $p->created_at?->toIso8601String();
            $row['allocations'] = $p->relationLoaded('allocations')
                ? $p->allocations->map(fn ($a): array => [
                    'paymentId' => (string) $a->supplier_payment_id,
                    'allocatedMinor' => (int) $a->allocated_minor,
                ])->all()
                : null;
        }

        return $row;
    }
}
