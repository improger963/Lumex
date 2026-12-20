<?php

namespace App\Services\Telegram;

use App\Enums\SupplierPayableStatus;
use App\Enums\TelegramEventType;
use App\Models\SupplierPayable;
use App\Services\Communication\TemplateRenderer;
use Illuminate\Support\Carbon;

/**
 * Supplier payment deadline alerts (Telegram Business Notification Center §2).
 *
 * A daily sweep over open / partially settled payables whose due date falls
 * within the configured horizon (`summary.supplier_due_days`, overdue included)
 * and alerts procurement-capable staff. Figures come from the payable itself —
 * outstanding = obligated − settled — never from an estimate.
 *
 * One alert per payable per due date: the idempotency suffix is the due date,
 * so a payable that stays open is re-noticed only when its due date changes,
 * and the notifier's throttle window collapses any repeat sweep of the same
 * day (§6).
 */
final class SupplierDueMonitor
{
    public function __construct(
        private readonly Notifier $notifier,
        private readonly TemplateRenderer $renderer,
    ) {}

    /**
     * @return int number of alert notifications queued
     */
    public function sweep(): int
    {
        $queued = 0;
        $timezone = (string) config('lumex.business_timezone', 'Asia/Yerevan');
        $today = Carbon::now($timezone)->startOfDay();
        $horizonDays = max(0, (int) config('lumex.communication.telegram.summary.supplier_due_days', 3));

        $payables = SupplierPayable::query()
            ->with(['supplier:id,name', 'invoice:id,invoice_number'])
            ->whereIn('status', [SupplierPayableStatus::Open, SupplierPayableStatus::PartiallySettled])
            ->whereNotNull('due_date')
            ->whereDate('due_date', '<=', $today->copy()->addDays($horizonDays)->toDateString())
            ->get();

        foreach ($payables as $payable) {
            $due = $payable->due_date;

            if ($due === null) {
                continue;
            }

            $dueDate = Carbon::parse($due, $timezone)->startOfDay();
            $daysUntilDue = (int) $today->diffInDays($dueDate, false);

            $queued += $this->notifier->notify(TelegramEventType::SupplierPaymentDue, [
                'supplierName' => (string) ($payable->supplier?->name ?? ''),
                'invoiceNumber' => (string) ($payable->invoice?->invoice_number ?? ''),
                'amount' => $this->renderer->formatAmd($payable->outstandingMinor()),
                'currency' => (string) ($payable->currency ?: config('lumex.currency', 'AMD')),
                'dueDate' => $dueDate->toDateString(),
                'daysUntilDue' => (string) $daysUntilDue,
            ], [
                'entityType' => 'supplier_payable',
                'entityId' => (string) $payable->id,
                // One alert per payable per due date — a changed due date is a
                // new obligation to notice, a repeated sweep of the same date
                // collides on the idempotency key (§6).
                'idempotencySuffix' => $dueDate->toDateString(),
            ]);
        }

        return $queued;
    }
}
