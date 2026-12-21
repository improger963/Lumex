<?php

namespace App\Actions\Procurement;

use App\Enums\AuditEvent;
use App\Enums\SupplierPaymentStatus;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Models\SupplierPayable;
use App\Models\SupplierPayment;
use App\Models\User;
use App\Services\Finance\Integration\SupplierLedger;
use App\Support\DocumentNumbers;
use Illuminate\Support\Facades\DB;

/**
 * V8.2.3 §12 / §13 — confirm a supplier payment and trigger the journal posting.
 *
 * Only confirmed payments create a journal entry. Confirmation also applies any
 * allocations to the linked payables (settled_minor increments) and advances any
 * unallocated amount to the advance balance. The posting itself is enqueued
 * inside the domain transaction via SupplierLedger.
 */
final class ConfirmSupplierPayment
{
    public function __construct(
        private readonly SupplierLedger $ledger,
    ) {}

    /**
     * @param  array{allocations?: list<array{payableId: int, amountMinor: int}>}  $input
     */
    public function handle(User $actor, SupplierPayment $payment, array $input = []): SupplierPayment
    {
        return DB::transaction(function () use ($actor, $payment, $input): SupplierPayment {
            /** @var SupplierPayment $locked */
            $locked = SupplierPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();

            if ($locked->status->isPostable()) {
                return $locked; // Idempotent: already confirmed.
            }

            if (! in_array($locked->status, [SupplierPaymentStatus::Draft, SupplierPaymentStatus::Pending], true)) {
                throw new ApiException(409, 'PAYMENT_NOT_CONFIRMABLE', 'Only a draft or pending payment may be confirmed.');
            }

            // Apply allocations if provided (and not already recorded).
            foreach ($input['allocations'] ?? [] as $alloc) {
                $payableId = (int) $alloc['payableId'];
                $amount = (int) $alloc['amountMinor'];

                if ($amount <= 0) {
                    continue;
                }

                /** @var SupplierPayable $payable */
                $payable = SupplierPayable::query()->whereKey($payableId)->lockForUpdate()->firstOrFail();

                if ($payable->supplier_id !== $locked->supplier_id) {
                    throw new ApiException(422, 'ALLOCATION_SUPPLIER_MISMATCH', 'Allocation payable belongs to a different supplier.');
                }

                $outstanding = $payable->outstandingMinor();
                $apply = min($amount, $outstanding);
                if ($apply <= 0) {
                    continue; // §14: prevent over-allocation.
                }

                $sourceEventId = 'spayment:'.$locked->id.':payable:'.$payable->id;
                $existing = $locked->allocations()->where('source_event_id', $sourceEventId)->exists();
                if (! $existing) {
                    $locked->allocations()->create([
                        'supplier_payable_id' => $payable->id,
                        'allocated_minor' => $apply,
                        'source_event_id' => $sourceEventId,
                    ]);
                }
            }

            // Transition payment.
            $locked->forceFill([
                'status' => SupplierPaymentStatus::Confirmed,
                'confirmed_by' => $actor->id,
                'confirmed_at' => now(),
                'payment_date' => $locked->payment_date ?? now()->toDateString(),
                'version' => $locked->version + 1,
            ])->save();

            // §13 — post inside the confirmation transaction.
            $this->ledger->onPaymentConfirmed($locked->load('allocations'), $actor);

            event(new FinanceEvent(
                audit: AuditEvent::SupplierPaymentConfirmed,
                broadcastType: 'finance.supplier_payment.confirmed',
                entityIds: [(string) $locked->id],
                actor: $actor,
                targetType: 'supplier_payment',
                targetId: (string) $locked->id,
            ));

            return $locked;
        });
    }

    /** Convenience: create a new payment then confirm it in one step. */
    public function createAndConfirm(User $actor, int $supplierId, array $input): SupplierPayment
    {
        $payment = DB::transaction(function () use ($supplierId, $input): SupplierPayment {
            return SupplierPayment::query()->create([
                'payment_number' => DocumentNumbers::next('SP', 'supplier_payments', 'payment_number'),
                'supplier_id' => $supplierId,
                'currency' => $input['currency'] ?? 'AMD',
                'amount_minor' => (int) $input['amountMinor'],
                'method_code' => $input['methodCode'] ?? 'bank_transfer',
                'settlement_account_id' => $input['settlementAccountId'] ?? null,
                'reference' => $input['reference'] ?? null,
                'supporting_document' => $input['supportingDocument'] ?? null,
                'payment_date' => $input['paymentDate'] ?? now()->toDateString(),
                'status' => SupplierPaymentStatus::Pending,
                'notes' => $input['notes'] ?? null,
                'idempotency_key' => $input['idempotencyKey'] ?? null,
                'version' => 1,
            ]);
        });

        return $this->handle($actor, $payment, $input);
    }
}
