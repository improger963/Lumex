<?php

namespace App\Actions\Procurement;

use App\Enums\AuditEvent;
use App\Enums\SupplierInvoiceStatus;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Models\GrniBalance;
use App\Models\SupplierInvoice;
use App\Models\User;
use App\Services\Finance\Integration\SupplierLedger;
use Illuminate\Support\Facades\DB;

/**
 * V8.2.3 §09 / §10 — recognize an approved supplier invoice.
 *
 * This is the accounting boundary: Dr GRNI / Cr supplier payable (plus any
 * cost adjustment). Only an approved invoice (status=approved) may be recognized.
 * After recognition the invoice becomes immutable.
 */
final class RecognizeSupplierInvoice
{
    public function __construct(
        private readonly SupplierLedger $ledger,
    ) {}

    public function handle(User $actor, SupplierInvoice $invoice): SupplierInvoice
    {
        return DB::transaction(function () use ($actor, $invoice): SupplierInvoice {
            /** @var SupplierInvoice $locked */
            $locked = SupplierInvoice::query()->with('lines')->whereKey($invoice->id)->lockForUpdate()->firstOrFail();

            if (! $locked->status->isRecognizable()) {
                throw new ApiException(409, 'INVOICE_NOT_RECOGNIZABLE',
                    'Only an approved supplier invoice may be recognized.');
            }

            $total = (int) $locked->total_minor;
            if ($total <= 0) {
                throw new ApiException(422, 'INVOICE_HAS_NO_VALUE', 'Cannot recognize a zero-value invoice.');
            }

            // Calculate GRNI offset: sum of grni_applied on lines, capped at outstanding GRNI.
            $grniApplied = (int) $locked->lines->sum('grni_applied_minor');
            // Also cap at the actual PO's outstanding GRNI.
            if ($locked->purchase_order_id !== null) {
                $outstanding = (int) GrniBalance::query()
                    ->where('purchase_order_id', $locked->purchase_order_id)
                    ->whereIn('status', ['open', 'partially_invoiced'])
                    ->sum(DB::raw('received_minor - invoiced_minor - returned_minor'));
                $grniApplied = min($grniApplied, $outstanding);
            } else {
                $grniApplied = 0; // No PO link → no GRNI offset; entire amount goes to cost_adjustment.
            }

            $costAdjustment = max(0, $total - $grniApplied);

            // Mark lines with actual applied GRNI amounts.
            $remaining = $grniApplied;
            foreach ($locked->lines as $line) {
                $lineGrni = min((int) $line->grni_applied_minor, $remaining);
                $line->forceFill(['grni_applied_minor' => $lineGrni])->save();
                $remaining -= $lineGrni;
            }

            // Transition invoice.
            $locked->forceFill([
                'status' => SupplierInvoiceStatus::Recognized,
                'recognized_at' => now(),
                'version' => $locked->version + 1,
            ])->save();

            // §10 — enqueue Dr GRNI / Cr AP inside this transaction.
            $this->ledger->onInvoiceRecognized($locked, $grniApplied, $costAdjustment, $actor);

            event(new FinanceEvent(
                audit: AuditEvent::SupplierInvoiceRecognized,
                broadcastType: 'finance.supplier_invoice.recognized',
                entityIds: [(string) $locked->id],
                actor: $actor,
                targetType: 'supplier_invoice',
                targetId: (string) $locked->id,
            ));

            return $locked;
        });
    }
}
