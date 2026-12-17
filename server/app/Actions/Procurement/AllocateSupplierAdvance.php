<?php

namespace App\Actions\Procurement;

use App\Enums\AuditEvent;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Models\SupplierAdvance;
use App\Models\SupplierPayable;
use App\Models\User;
use App\Services\Finance\Integration\SupplierLedger;
use Illuminate\Http\Request;

/**
 * V8.2.3 §14 — allocate a supplier advance against an outstanding payable.
 *
 * Posts Dr supplier payable / Cr supplier advance (settlement, not new cash).
 * The advance balance is capped by availableMinor() and the payable by outstandingMinor().
 */
final class AllocateSupplierAdvance
{
    public function __construct(
        private readonly Request $request,
        private readonly SupplierLedger $ledger,
    ) {}

    public function handle(User $actor, int $supplierId, int $payableId, int $amountMinor): void
    {
        /** @var SupplierPayable $payable */
        $payable = SupplierPayable::query()->whereKey($payableId)->firstOrFail();

        if ($payable->supplier_id !== $supplierId) {
            throw new ApiException(422, 'PAYABLE_SUPPLIER_MISMATCH', 'Payable does not belong to the specified supplier.');
        }

        if ($payable->status->isSettled()) {
            throw new ApiException(409, 'PAYABLE_ALREADY_SETTLED', 'This payable has already been fully settled.');
        }

        /** @var SupplierAdvance $advance */
        $advance = SupplierAdvance::query()->firstOrCreate(
            ['supplier_id' => $supplierId, 'currency' => $payable->currency],
            ['advanced_minor' => 0, 'allocated_minor' => 0, 'status' => 'active', 'version' => 1],
        );

        $available = $advance->availableMinor();
        if ($available <= 0) {
            throw new ApiException(422, 'NO_ADVANCE_AVAILABLE', 'No supplier advance available for allocation.');
        }

        $outstanding = $payable->outstandingMinor();
        if ($outstanding <= 0) {
            throw new ApiException(422, 'PAYABLE_SETTLED', 'Payable has no outstanding balance.');
        }

        $apply = min($amountMinor, $available, $outstanding);

        $this->ledger->allocateAdvance($advance, $payable, $apply, $actor);

        event(new FinanceEvent(
            audit: AuditEvent::SupplierAdvanceAllocated,
            broadcastType: 'finance.supplier_advance.allocated',
            entityIds: [(string) $advance->id, (string) $payable->id],
            actor: $actor,
            targetType: 'supplier_advance',
            targetId: (string) $advance->id,
        ));
    }
}
