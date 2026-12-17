<?php

namespace App\Services\Returns;

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentIntent;
use App\Models\ReturnDisposition;
use App\Models\ReturnInspection;
use App\Models\ReturnItem;
use App\Models\ReturnReceipt;
use App\Models\ReturnRequest;
use App\Models\ReturnStatusHistory;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * V7 Centralized Return Engine (§32-§43).
 *
 * Owns eligibility, request creation, RMA authorization, receipt, inspection,
 * disposition, refund obligation calculation and completion (§32). Integrates
 * with immutable order snapshots — refund amounts never use current prices (§32).
 * Approval alone neither restocks nor refunds (§35); restocking happens only
 * through InventoryEngine CustomerReturn on resellable dispositions (§36/§37).
 */
class ReturnEngine
{
    /**
     * Return window in days (configurable; merchant policy, never a hardcoded
     * legal claim §33). Zero disables commercial returns.
     */
    public function returnWindowDays(): int
    {
        return (int) config('lumex.returns.return_window_days', 14);
    }

    /**
     * Eligibility check (§32/§33/§34).
     *
     * @return array{eligible: bool, reason: ?string}
     */
    public function checkEligibility(Order $order): array
    {
        if ($order->isTerminal() && $order->status->value !== 'completed') {
            return ['eligible' => false, 'reason' => 'order_terminal'];
        }

        $window = $this->returnWindowDays();
        if ($window <= 0) {
            return ['eligible' => false, 'reason' => 'returns_disabled'];
        }

        $anchor = $order->completed_at ?? $order->placed_at;
        if ($anchor !== null && $anchor->copy()->addDays($window)->isPast()) {
            return ['eligible' => false, 'reason' => 'return_window_expired'];
        }

        return ['eligible' => true, 'reason' => null];
    }

    /**
     * Create a return request (§34). Ownership is enforced by the caller
     * (policy); quantities are validated against fulfilled quantities and
     * previous/pending returns (§34).
     *
     * @param  array  $items  list of ['order_item_id' => int, 'requested_qty' => numeric]
     */
    public function createRequest(Order $order, string $returnType, string $reasonCode, array $items, array $contact = []): ReturnRequest
    {
        $eligibility = $this->checkEligibility($order);
        if (! $eligibility['eligible']) {
            throw new RuntimeException('return_not_eligible:'.$eligibility['reason']);
        }

        $this->assertItemsValid($order, $items);

        return DB::transaction(function () use ($order, $returnType, $reasonCode, $items, $contact) {
            $request = ReturnRequest::create([
                'order_id' => $order->id,
                'user_id' => $order->user_id,
                'guest_token' => $order->user_id === null ? $order->guest_access_token : null,
                'rma_number' => DocumentNumbers::next('RMA', 'return_requests', 'rma_number'),
                'status' => 'pending_review',
                'return_type' => $returnType,
                'reason_code' => $reasonCode,
                'description' => $contact['description'] ?? null,
                'resolution_requested' => $contact['resolution_requested'] ?? null,
                'contact_name' => $contact['contact_name'] ?? null,
                'contact_phone' => $contact['contact_phone'] ?? null,
                'contact_email' => $contact['contact_email'] ?? null,
                'photos' => $contact['photos'] ?? null,
            ]);

            foreach ($items as $item) {
                ReturnItem::create([
                    'return_request_id' => $request->id,
                    'order_item_id' => $item['order_item_id'],
                    'requested_qty' => $item['requested_qty'],
                ]);
            }

            $this->recordHistory($request, null, 'pending_review', 'request_created', null, 'customer');

            Log::info('Return request created', [
                'request_id' => $request->id,
                'order_id' => $order->id,
                'rma' => $request->rma_number,
                'lines' => count($items),
            ]);

            return $request;
        });
    }

    /**
     * Authorize or reject (§35). Approval alone neither restocks nor refunds.
     * Fully approved requests move to awaiting_receipt.
     */
    public function authorize(ReturnRequest $request, User $admin, bool $approved, ?string $rejectionReason = null, ?array $approvedQtyByItem = null): ReturnRequest
    {
        if (! in_array($request->status, ['pending_review'], true)) {
            throw new RuntimeException('invalid_state_for_authorization');
        }

        return DB::transaction(function () use ($request, $admin, $approved, $rejectionReason, $approvedQtyByItem) {
            if ($approved) {
                if ($approvedQtyByItem !== null) {
                    foreach ($request->items as $item) {
                        $item->update([
                            'approved_qty' => $approvedQtyByItem[$item->order_item_id] ?? 0,
                        ]);
                    }
                }

                $anyApproved = $request->items()->where('approved_qty', '>', 0)->exists();

                $request->update([
                    'status' => $anyApproved ? 'awaiting_receipt' : 'rejected',
                    'approved_by_id' => $admin->id,
                    'approved_at' => now(),
                    'rejection_reason_code' => $anyApproved ? null : ($rejectionReason ?? 'none_approved'),
                ]);

                $this->recordHistory($request, 'pending_review', $anyApproved ? 'awaiting_receipt' : 'rejected',
                    $anyApproved ? 'return_approved' : 'nothing_approved', $admin->id, 'admin');
            } else {
                $request->update([
                    'status' => 'rejected',
                    'rejection_reason_code' => $rejectionReason ?? 'rejected',
                ]);

                $this->recordHistory($request, 'pending_review', 'rejected', 'return_rejected', $admin->id, 'admin');
            }

            Log::info('Return authorization decided', [
                'request_id' => $request->id,
                'admin_id' => $admin->id,
                'approved' => $approved,
            ]);

            return $request->fresh();
        });
    }

    /**
     * Record physical receipt (§36). Received quantities are frozen in the
     * receipt snapshot; the request moves to received.
     */
    public function recordReceipt(ReturnRequest $request, User $employee, array $receivedQtyByItem): ReturnReceipt
    {
        if (! in_array($request->status, ['awaiting_receipt', 'approved'], true)) {
            throw new RuntimeException('invalid_state_for_receipt');
        }

        return DB::transaction(function () use ($request, $employee, $receivedQtyByItem) {
            $snapshot = [];

            foreach ($request->items as $item) {
                $qty = (float) ($receivedQtyByItem[$item->order_item_id] ?? 0);
                $item->update(['received_qty' => $qty]);
                $snapshot[] = [
                    'order_item_id' => $item->order_item_id,
                    'received_qty' => $qty,
                ];
            }

            $receipt = ReturnReceipt::create([
                'return_request_id' => $request->id,
                'received_by_id' => $employee->id,
                'received_at' => now(),
                'items_snapshot' => $snapshot,
            ]);

            $request->update(['status' => 'received']);
            $this->recordHistory($request, 'awaiting_receipt', 'received', 'goods_received', $employee->id, 'admin');

            Log::info('Return receipt recorded', [
                'request_id' => $request->id,
                'receipt_id' => $receipt->id,
                'employee_id' => $employee->id,
            ]);

            return $receipt;
        });
    }

    /**
     * Record inspection (§36). Condition, packaging, damage and per-item result.
     */
    public function recordInspection(ReturnRequest $request, User $inspector, array $itemsResult, ?array $overallNotes = null): ReturnInspection
    {
        if (! in_array($request->status, ['received'], true)) {
            throw new RuntimeException('invalid_state_for_inspection');
        }

        return DB::transaction(function () use ($request, $inspector, $itemsResult, $overallNotes) {
            $inspection = ReturnInspection::create([
                'return_request_id' => $request->id,
                'inspected_by_id' => $inspector->id,
                'inspected_at' => now(),
                'items_result' => $itemsResult,
                'overall_notes' => $overallNotes,
            ]);

            $request->update(['status' => 'under_inspection']);
            $this->recordHistory($request, 'received', 'under_inspection', 'inspection_started', $inspector->id, 'admin');

            Log::info('Return inspection recorded', [
                'request_id' => $request->id,
                'inspection_id' => $inspection->id,
                'inspector_id' => $inspector->id,
            ]);

            return $inspection;
        });
    }

    /**
     * Record dispositions (§36/§37). Resellable quantities are the only ones
     * eligible for restocking via InventoryEngine CustomerReturn at original
     * cost (§37) — that movement is executed by the caller through InventoryEngine,
     * never here. Non-sellable stock is never exposed as available (§37).
     *
     * @param  array  $dispositions  list of ['return_item_id', 'disposition_type', 'quantity', 'notes']
     */
    public function recordDispositions(ReturnRequest $request, User $decider, array $dispositions): void
    {
        if (! in_array($request->status, ['under_inspection'], true)) {
            throw new RuntimeException('invalid_state_for_disposition');
        }

        DB::transaction(function () use ($request, $decider, $dispositions) {
            foreach ($dispositions as $d) {
                ReturnDisposition::create([
                    'return_request_id' => $request->id,
                    'return_item_id' => $d['return_item_id'],
                    'disposition_type' => $d['disposition_type'],
                    'quantity' => $d['quantity'],
                    'decided_by_id' => $decider->id,
                    'decided_at' => now(),
                    'notes' => $d['notes'] ?? null,
                ]);
            }

            $this->recordHistory($request, 'under_inspection', 'under_inspection', 'dispositions_recorded', $decider->id, 'admin');

            Log::info('Return dispositions recorded', [
                'request_id' => $request->id,
                'decider_id' => $decider->id,
                'count' => count($dispositions),
            ]);
        });
    }

    /**
     * Refund obligation amount (§38). Derived exclusively from the immutable
     * order commercial snapshot: applied unit price × returned qty, minus the
     * proportional line/cart discount share, plus the proportional tax share,
     * capped by the line total. Current prices are never used (§32/§38).
     * No restocking fees are invented (§38).
     */
    public function calculateRefund(ReturnRequest $request): int
    {
        $total = 0;

        foreach ($request->items()->with('orderItem')->get() as $item) {
            $orderItem = $item->orderItem;
            if ($orderItem === null) {
                continue;
            }

            $qty = (float) ($item->received_qty ?? $item->approved_qty ?? 0);
            if ($qty <= 0) {
                continue;
            }

            $orderedQty = max((float) $orderItem->quantity, 0.001);
            $ratio = min($qty / $orderedQty, 1.0);

            $unitShare = (int) round($orderItem->unit_applied_minor * $qty);
            $lineDiscountShare = (int) round($orderItem->line_discount_minor * $ratio);
            $cartShare = (int) round($orderItem->cart_allocation_minor * $ratio);
            $taxShare = (int) round($orderItem->tax_alloc_minor * $ratio);

            $lineRefund = $unitShare - $lineDiscountShare - $cartShare + $taxShare;
            $lineRefund = max(0, min($lineRefund, $orderItem->line_total_minor));

            $total += $lineRefund;
        }

        // Cumulative refunds never exceed eligible collected funds (§38).
        $intent = $this->settledIntent($request->order);
        if ($intent !== null) {
            $eligible = max(0, $intent->collected_minor - $intent->refunded_minor);
            $total = min($total, $eligible);
        }

        Log::info('Return refund calculated', [
            'request_id' => $request->id,
            'order_id' => $request->order_id,
            'refund_minor' => $total,
        ]);

        return $total;
    }

    /**
     * Complete the request (§32). Caller creates the Refund obligation via
     * RefundEngine when resolution_requested = refund (§39); completion here
     * only closes the RMA lifecycle.
     */
    public function complete(ReturnRequest $request, User $admin): ReturnRequest
    {
        if (! in_array($request->status, ['under_inspection', 'refund_pending'], true)) {
            throw new RuntimeException('invalid_state_for_completion');
        }

        return DB::transaction(function () use ($request, $admin) {
            $request->update([
                'status' => 'completed',
                'completed_at' => now(),
            ]);

            $this->recordHistory($request, 'under_inspection', 'completed', 'return_completed', $admin->id, 'admin');

            Log::info('Return request completed', [
                'request_id' => $request->id,
                'admin_id' => $admin->id,
            ]);

            return $request->fresh();
        });
    }

    /**
     * Cancel a request (§35). Only before receipt.
     */
    public function cancel(ReturnRequest $request, User $actor, string $reason = 'cancelled'): ReturnRequest
    {
        if (in_array($request->status, ['received', 'under_inspection', 'completed'], true)) {
            throw new RuntimeException('invalid_state_for_cancellation');
        }

        return DB::transaction(function () use ($request, $actor, $reason) {
            $from = $request->status;
            $request->update(['status' => 'cancelled']);
            $this->recordHistory($request, $from, 'cancelled', $reason, $actor->id, in_array('admin', $actor->roleNames(), true) ? 'admin' : 'customer');

            return $request->fresh();
        });
    }

    /**
     * The settled (captured) intent for an order, if any (§38).
     */
    protected function settledIntent(Order $order): ?PaymentIntent
    {
        return PaymentIntent::query()
            ->where('order_id', $order->id)
            ->where('status', 'captured')
            ->latest('id')
            ->first();
    }

    /**
     * Validate requested quantities against fulfilled quantities and existing
     * open/approved returns (§34 — no duplicates for the same remaining qty).
     */
    protected function assertItemsValid(Order $order, array $items): void
    {
        $orderItems = OrderItem::query()
            ->where('order_id', $order->id)
            ->get()
            ->keyBy('id');

        // Already committed quantities from non-cancelled requests (§34).
        $committed = ReturnItem::query()
            ->whereIn('order_item_id', $orderItems->keys())
            ->whereHas('request', function ($q) {
                $q->whereNotIn('status', ['rejected', 'cancelled', 'completed']);
            })
            ->get()
            ->groupBy('order_item_id');

        foreach ($items as $item) {
            $orderItem = $orderItems->get($item['order_item_id'] ?? 0);

            if ($orderItem === null) {
                throw new RuntimeException('order_item_not_found');
            }

            $requested = (float) $item['requested_qty'];
            if ($requested <= 0) {
                throw new RuntimeException('invalid_quantity');
            }

            $fulfilled = (float) $orderItem->fulfilled_qty;
            $alreadyRequested = $committed
                ->get($orderItem->id, collect())
                ->sum(fn ($ri) => max((float) ($ri->requested_qty ?? 0), (float) ($ri->approved_qty ?? 0)));

            if ($requested > $fulfilled - $alreadyRequested) {
                throw new RuntimeException('quantity_exceeds_eligible');
            }
        }
    }

    /**
     * Immutable status history (§35). reason_code stays within 40 chars.
     */
    protected function recordHistory(
        ReturnRequest $request,
        ?string $from,
        string $to,
        string $reasonCode,
        ?int $actorId,
        string $actorRole
    ): ReturnStatusHistory {
        return ReturnStatusHistory::create([
            'return_request_id' => $request->id,
            'from_state' => $from,
            'to_state' => $to,
            'reason_code' => mb_substr($reasonCode, 0, 40),
            'actor_id' => $actorId,
            'actor_role' => $actorRole,
        ]);
    }
}
