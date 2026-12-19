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
use Illuminate\Support\Collection;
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
     * Audit F20 — validation runs INSIDE the transaction with the order items
     * row-locked, so two concurrent requests serialise instead of both passing
     * the cap and over-committing the same units. Duplicate input lines for the
     * same order item are aggregated (the schema is unique per line), and
     * COMPLETED returns count toward the committed quantity — goods already
     * returned can never be returned again (§34).
     *
     * @param  array  $items  list of ['order_item_id' => int, 'requested_qty' => numeric]
     */
    public function createRequest(Order $order, string $returnType, string $reasonCode, array $items, array $contact = []): ReturnRequest
    {
        $eligibility = $this->checkEligibility($order);
        if (! $eligibility['eligible']) {
            throw new RuntimeException('return_not_eligible:'.$eligibility['reason']);
        }

        return DB::transaction(function () use ($order, $returnType, $reasonCode, $items, $contact) {
            // F20 — serialize concurrent creations on the order's own lines.
            $orderItems = OrderItem::query()
                ->where('order_id', $order->id)
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            // F20 — aggregate duplicate lines before the unique-constraint write.
            $aggregated = [];
            foreach ($items as $item) {
                $orderItemId = (int) ($item['order_item_id'] ?? 0);
                $aggregated[$orderItemId] = ($aggregated[$orderItemId] ?? 0.0) + (float) $item['requested_qty'];
            }

            $this->assertItemsValid($order, $orderItems, $aggregated);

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

            foreach ($aggregated as $orderItemId => $qty) {
                ReturnItem::create([
                    'return_request_id' => $request->id,
                    'order_item_id' => $orderItemId,
                    'requested_qty' => $qty,
                ]);
            }

            $this->recordHistory($request, null, 'pending_review', 'request_created', null, 'customer');

            Log::info('Return request created', [
                'request_id' => $request->id,
                'order_id' => $order->id,
                'rma' => $request->rma_number,
                'lines' => count($aggregated),
            ]);

            return $request;
        });
    }

    /**
     * Authorize or reject (§35). Approval alone neither restocks nor refunds.
     * Fully approved requests move to awaiting_receipt.
     *
     * Audit F21 — the state is re-checked under a row lock (a concurrent verb
     * can never slip between the check and the write). Approval quantities are
     * fenced: unknown order items are rejected, each approval is capped at the
     * requested quantity AND at the remaining eligible units (fulfilled minus
     * what every other request already committed). No quantity map with
     * approved=true means "approve the full requested quantity"; a partial map
     * treats missing lines as zero.
     */
    public function authorize(ReturnRequest $request, User $admin, bool $approved, ?string $rejectionReason = null, ?array $approvedQtyByItem = null): ReturnRequest
    {
        return DB::transaction(function () use ($request, $admin, $approved, $rejectionReason, $approvedQtyByItem) {
            /** @var ReturnRequest $locked */
            $locked = ReturnRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();

            if (! in_array($locked->status, ['pending_review'], true)) {
                throw new RuntimeException('invalid_state_for_authorization');
            }

            $locked->load('items.orderItem');

            if ($approved) {
                // F21 — reject input lines that do not belong to this request.
                $known = $locked->items->keyBy('order_item_id');
                foreach ((array) $approvedQtyByItem as $orderItemId => $qty) {
                    if (! $known->has((int) $orderItemId)) {
                        throw new RuntimeException('unknown_order_item');
                    }
                }

                // F21 — committed units from every OTHER request (completed ones
                // included: goods already returned stay returned).
                $committedOther = $this->committedQtyByOrderItem($locked->order_id, (int) $locked->id);

                foreach ($locked->items as $item) {
                    $requested = (float) $item->requested_qty;

                    // F21 — approval without a quantity map approves the full request.
                    $want = $approvedQtyByItem === null
                        ? $requested
                        : (float) ($approvedQtyByItem[$item->order_item_id] ?? 0);

                    if ($want < 0 || $want > $requested) {
                        throw new RuntimeException('approved_exceeds_requested');
                    }

                    $committedElsewhere = (float) ($committedOther[$item->order_item_id] ?? 0);
                    $eligible = max(0.0, (float) ($item->orderItem?->fulfilled_qty ?? 0) - $committedElsewhere);

                    if ($want > $eligible) {
                        throw new RuntimeException('approved_exceeds_eligible_units');
                    }

                    $item->update(['approved_qty' => $want]);
                }

                $anyApproved = $locked->items()->where('approved_qty', '>', 0)->exists();

                $locked->update([
                    'status' => $anyApproved ? 'awaiting_receipt' : 'rejected',
                    'approved_by_id' => $admin->id,
                    'approved_at' => now(),
                    'rejection_reason_code' => $anyApproved ? null : ($rejectionReason ?? 'none_approved'),
                ]);

                $this->recordHistory($locked, 'pending_review', $anyApproved ? 'awaiting_receipt' : 'rejected',
                    $anyApproved ? 'return_approved' : 'nothing_approved', $admin->id, 'admin');
            } else {
                $locked->update([
                    'status' => 'rejected',
                    'rejection_reason_code' => $rejectionReason ?? 'rejected',
                ]);

                $this->recordHistory($locked, 'pending_review', 'rejected', 'return_rejected', $admin->id, 'admin');
            }

            Log::info('Return authorization decided', [
                'request_id' => $locked->id,
                'admin_id' => $admin->id,
                'approved' => $approved,
            ]);

            return $locked->fresh();
        });
    }

    /**
     * Record physical receipt (§36). Received quantities are frozen in the
     * receipt snapshot; the request moves to received.
     *
     * Audit F21 — state is re-checked under a row lock; unknown order items are
     * rejected; and received quantity can never exceed the APPROVED quantity of
     * its line (over-receipt is physically meaningless and would inflate every
     * downstream refund/restock figure).
     */
    public function recordReceipt(ReturnRequest $request, User $employee, array $receivedQtyByItem): ReturnReceipt
    {
        return DB::transaction(function () use ($request, $employee, $receivedQtyByItem) {
            /** @var ReturnRequest $locked */
            $locked = ReturnRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();

            if (! in_array($locked->status, ['awaiting_receipt', 'approved'], true)) {
                throw new RuntimeException('invalid_state_for_receipt');
            }

            $locked->load('items');

            // F21 — reject input lines that do not belong to this request.
            $known = $locked->items->keyBy('order_item_id');
            foreach ((array) $receivedQtyByItem as $orderItemId => $qty) {
                if (! $known->has((int) $orderItemId)) {
                    throw new RuntimeException('unknown_order_item');
                }
            }

            $snapshot = [];

            foreach ($locked->items as $item) {
                $qty = (float) ($receivedQtyByItem[$item->order_item_id] ?? 0);

                if ($qty < 0) {
                    throw new RuntimeException('invalid_quantity');
                }

                // F21 — never receive more than was approved. Legacy rows
                // approved before per-item fencing existed cap at requested.
                $approved = $item->approved_qty !== null
                    ? (float) $item->approved_qty
                    : (float) $item->requested_qty;
                if ($qty > $approved) {
                    throw new RuntimeException('received_exceeds_approved');
                }

                $item->update(['received_qty' => $qty]);
                $snapshot[] = [
                    'order_item_id' => $item->order_item_id,
                    'received_qty' => $qty,
                ];
            }

            $receipt = ReturnReceipt::create([
                'return_request_id' => $locked->id,
                'received_by_id' => $employee->id,
                'received_at' => now(),
                'items_snapshot' => $snapshot,
            ]);

            $locked->update(['status' => 'received']);
            $this->recordHistory($locked, 'awaiting_receipt', 'received', 'goods_received', $employee->id, 'admin');

            Log::info('Return receipt recorded', [
                'request_id' => $locked->id,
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
     * Audit F22 — a disposition can only reference a return line OF THIS
     * REQUEST (foreign rows are rejected outright), the state is re-checked
     * under a row lock, and the cumulative disposition quantity per line can
     * never exceed what was physically received (repeatable inspection must not
     * invent units that never arrived).
     *
     * @param  array  $dispositions  list of ['return_item_id', 'disposition_type', 'quantity', 'notes']
     */
    public function recordDispositions(ReturnRequest $request, User $decider, array $dispositions): void
    {
        DB::transaction(function () use ($request, $decider, $dispositions) {
            /** @var ReturnRequest $locked */
            $locked = ReturnRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();

            if (! in_array($locked->status, ['under_inspection'], true)) {
                throw new RuntimeException('invalid_state_for_disposition');
            }

            $locked->load('items');

            // F22 — resolve items THROUGH the request only: a disposition can
            // never touch a line belonging to another RMA or another order.
            $owned = $locked->items->keyBy('id');

            // F22 — cumulative cap per line, seeded with what is already recorded
            // and accumulated within this very call (same-line duplicates included).
            $already = ReturnDisposition::query()
                ->where('return_request_id', $locked->id)
                ->get()
                ->groupBy('return_item_id');
            $used = [];
            foreach ($already as $itemId => $rows) {
                $used[(int) $itemId] = array_sum(array_map(fn ($r): float => (float) $r->quantity, $rows->all()));
            }

            foreach ($dispositions as $d) {
                $itemId = (int) $d['return_item_id'];
                $item = $owned->get($itemId);

                if ($item === null) {
                    throw new RuntimeException('disposition_item_not_owned');
                }

                $qty = (float) $d['quantity'];
                if ($qty <= 0) {
                    throw new RuntimeException('invalid_quantity');
                }

                $received = (float) ($item->received_qty ?? 0);
                $used[$itemId] = ($used[$itemId] ?? 0.0) + $qty;

                if ($used[$itemId] > $received) {
                    throw new RuntimeException('disposition_exceeds_received');
                }

                ReturnDisposition::create([
                    'return_request_id' => $locked->id,
                    'return_item_id' => $itemId,
                    'disposition_type' => $d['disposition_type'],
                    'quantity' => $qty,
                    'decided_by_id' => $decider->id,
                    'decided_at' => now(),
                    'notes' => $d['notes'] ?? null,
                ]);
            }

            $this->recordHistory($locked, 'under_inspection', 'under_inspection', 'dispositions_recorded', $decider->id, 'admin');

            Log::info('Return dispositions recorded', [
                'request_id' => $locked->id,
                'decider_id' => $decider->id,
                'count' => count($dispositions),
            ]);
        });
    }

    /**
     * Refund obligation amount (§38). Derived exclusively from the immutable
     * order commercial snapshot via the shared {@see RefundAllocator} (audit
     * F24 — the unit share never subtracts the line discount twice and the cap
     * is the tax-inclusive paid line). Current prices are never used (§32/§38).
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

            $total += RefundAllocator::forLine($orderItem, $qty);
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
     * committed returns (§34 — no duplicates for the same remaining qty).
     * Audit F20 — COMPLETED requests count toward the committed quantity: goods
     * already returned through a closed RMA are never returnable again.
     *
     * @param  Collection<int, OrderItem>  $orderItems
     * @param  array<int, float>  $aggregated  requested qty per order item id
     */
    protected function assertItemsValid(Order $order, $orderItems, array $aggregated): void
    {
        $committed = $this->committedQtyByOrderItem($order->id);

        foreach ($aggregated as $orderItemId => $requested) {
            $orderItem = $orderItems->get($orderItemId);

            if ($orderItem === null) {
                throw new RuntimeException('order_item_not_found');
            }

            if ($requested <= 0) {
                throw new RuntimeException('invalid_quantity');
            }

            $fulfilled = (float) $orderItem->fulfilled_qty;
            $alreadyCommitted = (float) ($committed[$orderItemId] ?? 0);

            if ($requested > $fulfilled - $alreadyCommitted) {
                throw new RuntimeException('quantity_exceeds_eligible');
            }
        }
    }

    /**
     * Audit F20 — units already committed by OTHER return requests on this order.
     * Active requests commit max(requested, approved); COMPLETED requests commit
     * what was actually resolved (received ?? approved ?? requested). Rejected
     * and cancelled requests commit nothing.
     *
     * @return array<int, float> order_item_id => committed qty
     */
    protected function committedQtyByOrderItem(int $orderId, ?int $excludeRequestId = null): array
    {
        $rows = ReturnItem::query()
            ->whereIn('order_item_id', function ($q) use ($orderId) {
                $q->select('id')->from('order_items')->where('order_id', $orderId);
            })
            ->whereHas('request', function ($q) use ($excludeRequestId) {
                $q->whereNotIn('status', ['rejected', 'cancelled']);
                if ($excludeRequestId !== null) {
                    $q->where('id', '!=', $excludeRequestId);
                }
            })
            ->with('request:id,status')
            ->get();

        $committed = [];
        foreach ($rows as $row) {
            $status = $row->request?->status;
            if ($status === null) {
                continue;
            }

            // F20 — a completed RMA commits what was actually resolved; an
            // active RMA commits its fence (max of requested/approved).
            $qty = $status === 'completed'
                ? (float) ($row->received_qty ?? $row->approved_qty ?? $row->requested_qty)
                : max((float) $row->requested_qty, (float) ($row->approved_qty ?? 0));

            $committed[(int) $row->order_item_id] = ($committed[(int) $row->order_item_id] ?? 0.0) + $qty;
        }

        return $committed;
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
