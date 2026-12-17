<?php

namespace App\Http\Resources;

use App\Models\SupplierPayment;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin SupplierPayment */
final class SupplierPaymentResource extends JsonResource
{
    public function __construct(
        SupplierPayment $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var SupplierPayment $p */
        $p = $this->resource;

        $row = [
            'id' => (string) $p->id,
            'uuid' => $p->uuid,
            'paymentNumber' => $p->payment_number,
            'supplierId' => (string) $p->supplier_id,
            'supplierName' => $p->supplier?->name,
            'currency' => $p->currency,
            'amountMinor' => (int) $p->amount_minor,
            'allocatedMinor' => $p->allocatedMinor(),
            'unallocatedMinor' => $p->unallocatedMinor(),
            'methodCode' => $p->method_code,
            'paymentDate' => $p->payment_date?->toDateString(),
            'reference' => $p->reference,
            'status' => $p->status?->value,
            'statusLabel' => $p->status?->label(),
            'version' => (int) $p->version,
        ];

        if ($this->detail) {
            $row['confirmedAt'] = $p->confirmed_at?->toIso8601String();
            $row['notes'] = $p->notes;
            $row['allocations'] = $p->relationLoaded('allocations')
                ? $p->allocations->map(fn ($a): array => [
                    'payableId' => (string) $a->supplier_payable_id,
                    'allocatedMinor' => (int) $a->allocated_minor,
                ])->all()
                : null;
        }

        return $row;
    }
}
