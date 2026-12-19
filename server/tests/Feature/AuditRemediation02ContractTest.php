<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\FinancialPostingType;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\PostingJobStatus;
use App\Models\CustomerReceivable;
use App\Models\FinancialPostingJob;
use App\Models\InventoryMovement;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;
use App\Models\PaymentMethod;
use App\Models\PaymentTransaction;
use App\Models\ReceivableIntegrationJob;
use App\Models\Refund;
use App\Models\ReturnDisposition;
use App\Models\ReturnItem;
use App\Models\ReturnRequest;
use App\Models\Role;
use App\Models\User;
use App\Services\Finance\Integration\ReceivableIntegrationQueue;
use App\Services\Finance\Integration\ReceivableLedger;
use App\Services\Payments\PaymentEngine;
use App\Services\Payments\Providers\IdramPaymentProvider;
use App\Services\Returns\RefundAllocator;
use App\Services\Returns\RefundEngine;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

/**
 * Contract coverage for AUDIT REMEDIATION 02 (commerce, inventory & financial
 * integrity). Every test pins one fixed finding through the real HTTP stack or
 * the authoritative engine — never through mocks:
 *
 *  - F12  intent cancellation cancels open attempts (engine-level; no HTTP verb).
 *  - F13  capture is serialized, funds-capped and semantically idempotent.
 *  - F14  a captured attempt is never relabellable as failed (stable 409).
 *  - F15  a partially collected intent may open its REMAINDER attempt.
 *  - F16  the Idram provider stays honestly disabled even with credentials.
 *  - F20  duplicate request lines aggregate; completed RMAs consume eligibility.
 *  - F21  approval quantities are fenced (requested cap + eligible units).
 *  - F22  dispositions are ownership-scoped and capped by received quantity.
 *  - F23  an absent approvedQuantities map means "approve the full request".
 *  - F24  refund math never double-counts the line discount (shared allocator).
 *  - F25  RMA completion + refund obligation commit atomically or not at all.
 *  - F26  open obligations fence the collected funds of the settled intent.
 *  - F27  execution is claimed once, replays honestly, never blind-re-calls a
 *         provider refund already in flight.
 *  - F28  fulfilment carries the ORIGINAL acquisition cost into COGS.
 *  - F29  an executed refund unwinds the unearned customer-advance pool.
 *  - F30  restock COGS reversals are keyed per disposition, never per total.
 *  - F35  the receivable integration is a durable, idempotent outbox intent.
 */
final class AuditRemediation02ContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    // ── F13 / F15 — attempt invariant and remainder collection ────────────────

    public function test_f13_f15_only_the_remainder_is_collectible_and_one_attempt_stays_open(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 10000);

        // A partially collected intent: 6000 of 10000 already in hand.
        $intent = PaymentIntent::query()->create([
            'order_id' => $order->id,
            'amount_minor' => 10000,
            'collected_minor' => 6000,
            'refunded_minor' => 0,
            'currency' => 'AMD',
            'method_code' => 'cash_on_delivery',
            'status' => 'created',
            'expires_at' => now()->addDay(),
            'idempotency_key' => (string) Str::uuid(),
        ]);

        // F15 — the remainder attempt opens for exactly the outstanding amount.
        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intent->id}/attempts")
            ->assertCreated()
            ->assertJsonPath('attempt.amountMinor', 4000)
            ->json('attempt.id');

        // F13 — a second attempt while one is open is the overcollection hole.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intent->id}/attempts")
            ->assertStatus(422)
            ->assertJsonPath('code', 'AN OPEN PAYMENT ATTEMPT ALREADY EXISTS FOR THIS INTENT');

        // Collecting the remainder settles the intent completely.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 4000])
            ->assertOk();

        $intent->refresh();
        $this->assertSame(10000, $intent->collected_minor);
        $this->assertSame('captured', $intent->status);

        // F15 — once fully collected, no further attempt can be opened.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intent->id}/attempts")
            ->assertStatus(422)
            ->assertJsonPath('code', 'PAYMENT ALREADY COLLECTED FOR THIS INTENT');

        // Engine-level invariant holds for the same promise.
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Payment already collected for this intent');
        app(PaymentEngine::class)->createAttempt($intent->fresh(), $admin);
    }

    public function test_f13_capture_never_exceeds_outstanding_and_is_idempotent(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 10000);

        $intent = PaymentIntent::query()->create([
            'order_id' => $order->id,
            'amount_minor' => 10000,
            'collected_minor' => 6000,
            'refunded_minor' => 0,
            'currency' => 'AMD',
            'method_code' => 'cash_on_delivery',
            'status' => 'created',
            'expires_at' => now()->addDay(),
            'idempotency_key' => (string) Str::uuid(),
        ]);

        $engine = app(PaymentEngine::class);
        $attempt = $engine->createAttempt($intent, $admin);

        // A mis-sized attempt can never overcollect the aggregate outstanding.
        $attempt->forceFill(['amount_minor' => 10000])->save();
        $result = $engine->capturePayment($attempt->fresh(), $admin);
        $this->assertFalse($result['success']);
        $this->assertSame('capture_exceeds_outstanding', $result['error']);
        $this->assertSame(6000, $intent->fresh()->collected_minor);

        // The honest capture lands once under the stable attempt-derived key.
        $attempt->forceFill(['amount_minor' => 4000])->save();
        $this->assertTrue($engine->capturePayment($attempt->fresh(), $admin)['success']);

        $this->assertSame(1, PaymentTransaction::query()
            ->where('idempotency_key', 'capture:attempt:'.$attempt->id)->count());
        $this->assertSame(10000, $intent->fresh()->collected_minor);

        // A replay of the same capture is refused, never double-booked.
        $this->assertSame('attempt_not_captureable', $engine->capturePayment($attempt->fresh(), $admin)['error']);
    }

    // ── F14 — failure never rewrites committed money ─────────────────────────

    public function test_f14_captured_attempt_cannot_be_failed_but_open_ones_can(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 10000);
        $intent = $this->makeCapturedIntent($order, 10000);

        $captured = PaymentAttempt::query()->create([
            'payment_intent_id' => $intent->id,
            'provider_code' => 'cash_on_delivery',
            'amount_minor' => 10000,
            'status' => 'captured',
        ]);

        // F14 — relabelling committed money as failed is a stable 409, not a 500.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$captured->id}/fail", ['reasonCode' => 'oops'])
            ->assertStatus(409)
            ->assertJsonPath('code', 'ATTEMPT_NOT_FAILABLE');

        $this->assertSame('captured', $captured->fresh()->status);

        try {
            app(PaymentEngine::class)->failPayment($captured->fresh(), 'oops', $admin);
            $this->fail('failPayment must refuse a captured attempt.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('cannot be marked failed', $e->getMessage());
        }

        // An open attempt may still be failed honestly (its own intent — the
        // intents table is unique per order).
        $open = PaymentAttempt::query()->create([
            'payment_intent_id' => $this->makeCreatedIntent($this->makeOrder($this->makeCustomer(), 10000))->id,
            'provider_code' => 'cash_on_delivery',
            'amount_minor' => 10000,
            'status' => 'pending',
        ]);
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$open->id}/fail", ['reasonCode' => 'card_declined'])
            ->assertOk();
        $this->assertSame('failed', $open->fresh()->status);
    }

    // ── F12 — cancellation cancels the open attempts ──────────────────────────

    public function test_f12_cancelling_an_intent_cancels_its_open_attempts(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 10000);

        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()->json('intent.id');
        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()->json('attempt.id');

        // F12 — the cancellation reason is captured, open attempts die with it.
        app(PaymentEngine::class)->cancelPaymentIntent(PaymentIntent::query()->findOrFail($intentId), $admin, 'customer_request');

        $this->assertSame('cancelled', PaymentIntent::query()->findOrFail($intentId)->status);
        $this->assertSame('cancelled', PaymentAttempt::query()->findOrFail($attemptId)->status);
    }

    // ── F16 — the Idram provider stays honestly disabled ──────────────────────

    public function test_f16_idram_never_claims_configuration_without_an_implementation(): void
    {
        Config::set('lumex.payments.idram', [
            'merchant_id' => 'merchant-x',
            'merchant_signature' => 'signature-x',
            'api_url' => 'https://example.invalid/api',
            'callback_url' => 'https://example.invalid/callback',
        ]);

        $provider = app(IdramPaymentProvider::class);

        $this->assertFalse($provider->isImplemented(), 'F16 — an unimplemented provider is never implemented.');
        $this->assertFalse($provider->isConfigured(), 'F16 — credentials never activate an unimplemented provider.');

        foreach ($provider->capabilities() as $capability) {
            $this->assertFalse($capability, 'F16 — no capability may be claimed before the official integration.');
        }
    }

    // ── F20 — aggregation and completed-RMA eligibility ───────────────────────

    public function test_f20_duplicate_request_lines_aggregate_into_one_return_item(): void
    {
        $customer = $this->makeCustomer();
        $order = $this->makeCompletedOrder($customer, [['qty' => 2, 'fulfilled' => 2]]);
        $orderItem = $order->items->first();

        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                ],
            ])
            ->assertCreated()->json('return.id');

        // F20 — the duplicate lines collapse into ONE aggregated row of qty 2.
        $this->assertSame(1, ReturnItem::query()->where('return_request_id', $returnId)->count());
        $this->assertSame(2.0, (float) ReturnItem::query()->where('return_request_id', $returnId)->sole()->requested_qty);
    }

    public function test_f20_a_completed_rma_consumes_the_eligible_units_forever(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $order = $this->makeCompletedOrder($customer, [['qty' => 2, 'fulfilled' => 2]]);
        $orderItem = $order->items->first();

        // First RMA runs the full lifecycle and completes (exchange resolution).
        $returnId = $this->openRmaThroughDisposition($customer, $admin, $order, (int) $orderItem->id, 2, 'exchange');
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/complete")->assertOk();

        // F20 — the goods are gone: a second request for the same units is refused.
        $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'QUANTITY_EXCEEDS_ELIGIBLE');
    }

    // ── F21 / F23 — approval fencing and the absent-map contract ──────────────

    public function test_f21_f23_approval_quantities_are_fenced_and_receipt_honors_them(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $order = $this->makeCompletedOrder($customer, [['qty' => 2, 'fulfilled' => 2]]);
        $orderItem = $order->items->first();

        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $orderItem->id, 'requestedQty' => 2]],
            ])
            ->assertCreated()->json('return.id');

        // F21 — approving beyond the requested quantity is refused.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/authorize", [
                'approved' => true,
                'approvedQuantities' => [$orderItem->id => 3],
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'APPROVED_EXCEEDS_REQUESTED');

        // F21 — approving an order item this request does not own is refused.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/authorize", [
                'approved' => true,
                'approvedQuantities' => [999999 => 1],
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'UNKNOWN_ORDER_ITEM');

        // F23 — a partial map is honoured exactly (missing lines are zero).
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/authorize", [
                'approved' => true,
                'approvedQuantities' => [$orderItem->id => 1],
            ])
            ->assertOk()
            ->assertJsonPath('return.status', 'awaiting_receipt');
        $this->assertSame(1.0, (float) ReturnItem::query()->where('return_request_id', $returnId)->sole()->approved_qty);

        // F21 — receipt is capped by the APPROVED quantity, not the requested one.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/receipt", ['quantities' => [$orderItem->id => 2]])
            ->assertStatus(422)
            ->assertJsonPath('code', 'RECEIVED_EXCEEDS_APPROVED');

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/receipt", ['quantities' => [$orderItem->id => 1]])
            ->assertOk()
            ->assertJsonPath('return.status', 'received');
    }

    public function test_f23_an_absent_quantity_map_approves_the_full_request(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $order = $this->makeCompletedOrder($customer, [['qty' => 2, 'fulfilled' => 2]]);
        $orderItem = $order->items->first();

        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $orderItem->id, 'requestedQty' => 2]],
            ])
            ->assertCreated()->json('return.id');

        // F23 — the key is `sometimes`: absent means full approval, never a crash.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/authorize", ['approved' => true])
            ->assertOk()
            ->assertJsonPath('return.status', 'awaiting_receipt');

        $this->assertSame(2.0, (float) ReturnItem::query()->where('return_request_id', $returnId)->sole()->approved_qty);
    }

    // ── F22 — disposition ownership and received cap ──────────────────────────

    public function test_f22_dispositions_are_ownership_scoped_and_capped_by_receipt(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();

        // The RMA under test: one unit requested, received, inspected.
        $orderA = $this->makeCompletedOrder($customer, [['qty' => 2, 'fulfilled' => 2]]);
        $itemA = $orderA->items->first();
        $returnA = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$orderA->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $itemA->id, 'requestedQty' => 1]],
            ])
            ->assertCreated()->json('return.id');
        $this->authorizeAndReceive($admin, $returnA, $itemA->id, 1);
        $returnItemA = ReturnItem::query()->where('return_request_id', $returnA)->sole();
        $this->inspectForResale($admin, $returnA, $returnItemA->id);

        // A foreign RMA's return item is never dispositionable here (same customer,
        // different order — ownership is per RMA line, not per shopper).
        $orderB = $this->makeCompletedOrder($customer, [['qty' => 1, 'fulfilled' => 1]]);
        $returnB = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$orderB->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $orderB->items->first()->id, 'requestedQty' => 1]],
            ])
            ->assertCreated()->json('return.id');
        $foreignItem = ReturnItem::query()->where('return_request_id', $returnB)->sole();

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnA}/dispositions", [
                'dispositions' => [
                    ['returnItemId' => $foreignItem->id, 'dispositionType' => 'resellable', 'quantity' => 1],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'DISPOSITION_ITEM_NOT_OWNED');

        // F22 — dispositions accumulate against the RECEIVED quantity (1 here).
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnA}/dispositions", [
                'dispositions' => [
                    ['returnItemId' => $returnItemA->id, 'dispositionType' => 'resellable', 'quantity' => 1],
                ],
            ])
            ->assertOk();

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnA}/dispositions", [
                'dispositions' => [
                    ['returnItemId' => $returnItemA->id, 'dispositionType' => 'resellable', 'quantity' => 1],
                ],
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'DISPOSITION_EXCEEDS_RECEIVED');
    }

    // ── F24 — refund math never double-counts the discount ────────────────────

    public function test_f24_refund_math_never_double_counts_discount_and_tax(): void
    {
        // Crafted snapshot: 10000 base, 2000 line discount already applied into
        // the 8000 unit price, 500 cart allocation, 1000 tax, 7500 pre-tax line.
        $item = new OrderItem([
            'quantity' => 1,
            'unit_base_minor' => 10000,
            'unit_applied_minor' => 8000,
            'line_discount_minor' => 2000,
            'cart_allocation_minor' => 500,
            'tax_alloc_minor' => 1000,
            'line_total_minor' => 7500,
        ]);

        // F24 — unit share minus cart share plus tax share, capped at the paid line.
        $this->assertSame(8500, RefundAllocator::forLine($item, 1.0));
        $this->assertSame(4250, RefundAllocator::forLine($item, 0.5));

        // End to end: the completed RMA raises exactly this obligation.
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $order = $this->makeCompletedOrder($customer, [[
            'qty' => 1, 'fulfilled' => 1, 'unit_base' => 10000, 'unit_applied' => 8000,
            'line_discount' => 2000, 'cart_allocation' => 500, 'tax' => 1000, 'line_total' => 7500,
        ]]);
        $this->makeCapturedIntent($order, 10000);
        $orderItem = $order->items->first();

        $returnId = $this->openRmaThroughDisposition($customer, $admin, $order, (int) $orderItem->id, 1, 'refund');
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/complete")->assertOk();

        // The old formula double-subtracted the line discount (6500); the truth is 8500.
        $this->assertDatabaseHas('refunds', [
            'order_id' => $order->id,
            'amount_minor' => 8500,
            'source' => 'customer_return',
        ]);
    }

    // ── F25 — completion and obligation commit atomically ─────────────────────

    public function test_f25_completion_rolls_back_when_the_obligation_cannot_be_raised(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        // Paid-looking order with NO captured intent: the obligation has no funds.
        $order = $this->makeCompletedOrder($customer, [['qty' => 1, 'fulfilled' => 1]]);
        $orderItem = $order->items->first();

        $returnId = $this->openRmaThroughDisposition($customer, $admin, $order, (int) $orderItem->id, 1, 'refund');

        // F25 — the whole completion rolls back: the RMA stays inspectable.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/complete")
            ->assertStatus(422)
            ->assertJsonPath('code', 'NO_CAPTURED_FUNDS_FOR_REFUND');

        $this->assertSame('under_inspection', ReturnRequest::query()->findOrFail($returnId)->status);
        $this->assertSame(0, Refund::query()->where('order_id', $order->id)->count());
    }

    // ── F26 — open obligations fence the collected funds ──────────────────────

    public function test_f26_open_obligations_fence_the_collected_funds(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 10000);
        $this->makeCapturedIntent($order, 10000);

        // F26 — the first obligation claims 6000 of the captured funds.
        $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 6000,
            ])
            ->assertCreated()
            ->assertJsonPath('refund.status', 'requested');

        // A second obligation for the same money is refused while the first is open.
        $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 6000,
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'REFUND_EXCEEDS_ELIGIBLE_FUNDS');

        // The quoted refundable remainder excludes the open claim.
        $this->assertSame(4000, app(RefundEngine::class)->getRefundableAmount($order->fresh()));
    }

    // ── F27 — execution claim, honest replay, provider guard ──────────────────

    public function test_f27_execution_is_claimed_once_and_replays_honestly(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 10000);
        $this->makeCapturedIntent($order, 10000);

        $refundId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 5000,
            ])
            ->assertCreated()->json('refund.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/refunds/{$refundId}/approve")->assertOk();

        // F27 — execution settles once and writes the stable-key ledger entry.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertOk()
            ->assertJsonPath('refund.status', 'succeeded');

        // F27 — replaying a succeeded execution is an honest no-op success.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertOk()
            ->assertJsonPath('refund.status', 'succeeded');

        $this->assertSame(1, PaymentTransaction::query()
            ->where('idempotency_key', 'refund_execution:'.$refundId)->count());
        $this->assertSame(5000, PaymentIntent::query()->where('order_id', $order->id)->sole()->refunded_minor);
    }

    public function test_f27_a_provider_refund_already_in_flight_demands_reconciliation(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 10000);
        $this->makeCapturedIntent($order, 10000);

        $refund = Refund::query()->create([
            'order_id' => $order->id,
            'payment_intent_id' => PaymentIntent::query()->where('order_id', $order->id)->sole()->id,
            'source' => 'cancellation',
            'amount_minor' => 3000,
            'currency' => 'AMD',
            'status' => 'processing',
            'execution_method' => 'provider',
            'idempotency_key' => (string) Str::uuid(),
        ]);

        // F27 — the provider may already hold the money: never blind-re-call.
        $result = app(RefundEngine::class)->executeRefund($refund, $admin, 'provider');
        $this->assertFalse($result['success']);
        $this->assertSame('provider_refund_reconciliation_required', $result['error']);
        $this->assertSame(0, PaymentTransaction::query()->where('type', 'refund')->count());
    }

    // ── F28 / F30 — fulfilment cost capture and per-disposition reversals ─────

    public function test_f28_f30_fulfilment_posts_historical_cogs_and_restock_reverses_per_disposition(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeCustomer();
        $warehouseId = $this->createWarehouse($admin, 'WH-AR2');
        $productId = $this->publishProduct($admin, 'LX-AR2-1');
        $this->adjust($admin, $warehouseId, $productId, 4, 3000);

        // Place two units at a verified 3000 acquisition cost.
        $orderId = $this->placeOrder($customer, $productId, 2);
        $order = Order::query()->findOrFail($orderId);

        // F28 — fulfilment consumes the reservation carrying the ORIGINAL cost.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/fulfill")->assertOk();

        $movement = InventoryMovement::query()
            ->where('type', 'reservation_consumed')
            ->where('reference_id', (string) $orderId)
            ->sole();
        $this->assertSame(3000, (int) $movement->unit_cost_minor);

        // 2 units × 3000 = 6000 COGS posted at the transfer-of-control boundary.
        $cogsJob = FinancialPostingJob::query()->where('source_event_id', 'order:'.$orderId.':cogs:6000')->sole();
        $this->assertSame(PostingJobStatus::Posted, $cogsJob->status);
        $this->assertSame(6000, (int) CustomerReceivable::query()->where('order_id', $orderId)->sole()->cogs_minor);

        // Full RMA for both units, resellable, split into two dispositions.
        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$orderId}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $order->items->first()->id, 'requestedQty' => 2]],
                'resolutionRequested' => 'exchange',
            ])
            ->assertCreated()->json('return.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/authorize", ['approved' => true])->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/receipt", [
            'quantities' => [$order->items->first()->id => 2],
        ])->assertOk();
        $returnItem = ReturnItem::query()->where('return_request_id', $returnId)->sole();
        $this->inspectForResale($admin, $returnId, $returnItem->id);

        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/dispositions", [
            'dispositions' => [
                ['returnItemId' => $returnItem->id, 'dispositionType' => 'resellable', 'quantity' => 1],
                ['returnItemId' => $returnItem->id, 'dispositionType' => 'resellable', 'quantity' => 1],
            ],
        ])->assertOk();

        $dispositionIds = ReturnDisposition::query()
            ->where('return_request_id', $returnId)->orderBy('id')->pluck('id')->all();
        $this->assertCount(2, $dispositionIds);

        // F30 — the restock reverses 6000 total, one posting per disposition.
        $restock = $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/restock", [
            'dispositionIds' => $dispositionIds,
            'warehouseId' => $warehouseId,
        ])->assertOk();
        $this->assertSame(6000, (int) $restock->json('restock_cost_minor'));

        $reversals = FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::CustomerReturnRestocked->value)
            ->orderBy('id')
            ->get();
        $this->assertCount(2, $reversals);
        foreach ($reversals as $index => $job) {
            $this->assertSame(PostingJobStatus::Posted, $job->status);
            $this->assertSame(3000, (int) $job->payload['cost_minor']);
            $this->assertSame(
                'rma:'.$returnId.':restock_disp:'.$dispositionIds[$index],
                $job->source_event_id,
                'F30 — each reversal carries its own stable per-disposition key.',
            );
        }

        // The shelf is whole again.
        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")
            ->assertOk()
            ->assertJsonPath('totals.onHand', 4);
    }

    // ── F29 — an executed refund unwinds the unearned advance ─────────────────

    public function test_f29_an_executed_refund_unwinds_the_unearned_advance_pool(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 5000);

        // Money arrives before any recognition: it only credits the advance pool.
        app(ReceivableLedger::class)->onPaymentReceived($order, 5000, 'AMD', $admin);
        $receivable = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(5000, $receivable->advanced_minor);
        $this->assertSame(0, $receivable->recognized_minor);

        $this->makeCapturedIntent($order, 5000);

        $refundId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 5000,
            ])
            ->assertCreated()->json('refund.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/refunds/{$refundId}/approve")->assertOk();
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertOk();

        // F29 — never-earned money leaves the pool; nothing is fabricated.
        $receivable->refresh();
        $this->assertSame(0, $receivable->advanced_minor);
        $this->assertSame(0, $receivable->refunded_minor);
    }

    // ── F35 — durable receivable integration intent ───────────────────────────

    public function test_f35_a_cash_capture_books_a_durable_idempotent_receivable_intent(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 10000);

        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()->json('intent.id');
        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()->json('attempt.id');
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 10000])
            ->assertOk();

        // F35 — the integration intent committed with the payment and resolved.
        $txn = PaymentTransaction::query()->where('order_id', $order->id)->sole();
        $job = ReceivableIntegrationJob::query()->sole();
        $this->assertSame('payment_received', $job->kind);
        $this->assertSame(PostingJobStatus::Posted, $job->status);
        $this->assertSame('payment_transaction:'.$txn->id.':receivable', $job->source_event_id);
        $this->assertSame(10000, (int) $job->payload['amount_minor']);
        $this->assertSame(10000, (int) CustomerReceivable::query()->where('order_id', $order->id)->sole()->advanced_minor);

        // F35 — re-enqueueing the same transaction never forks the intent.
        app(ReceivableIntegrationQueue::class)->enqueuePaymentReceived($txn, (int) $order->id, 'AMD', $admin);
        $this->assertSame(1, ReceivableIntegrationJob::query()->count());
    }

    // ─── Helpers ───────────────────────────────────────────────────────────────

    private function seedCashPaymentMethod(): void
    {
        PaymentMethod::query()->updateOrCreate(
            ['code' => 'cash_on_delivery'],
            [
                'kind' => 'offline',
                'provider' => 'cash',
                'name_hy' => ['hy' => 'Կանխիկ վճարում'],
                'name_ru' => ['ru' => 'Наличный расчёт'],
                'is_active' => true,
                'display_order' => 1,
            ],
        );
    }

    private function makeOrder(User $customer, int $totalMinor): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-AR2-'.uniqid(),
            'user_id' => $customer->id,
            'status' => OrderStatus::Pending,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => OrderDeliveryStatus::None,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $totalMinor,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => $totalMinor,
            'placed_at' => now(),
        ]);

        OrderItem::query()->create([
            'order_id' => $order->id,
            'sellable_type' => 'product',
            'sellable_id' => 1,
            'sku' => 'LX-AR2-'.uniqid(),
            'name_hy' => 'Փորձնական ապրանք',
            'name_ru' => 'Тестовый товар',
            'quantity' => 1,
            'fulfilled_qty' => 0,
            'unit_base_minor' => $totalMinor,
            'unit_applied_minor' => $totalMinor,
            'line_discount_minor' => 0,
            'cart_allocation_minor' => 0,
            'tax_alloc_minor' => 0,
            'line_total_minor' => $totalMinor,
            'currency' => 'AMD',
        ]);

        return $order->load('items');
    }

    /**
     * A completed, delivered order with fully fulfilled lines — the RMA sandbox.
     *
     * @param  list<array{qty?:int, fulfilled?:int, unit_base?:int, unit_applied?:int, line_discount?:int, cart_allocation?:int, tax?:int, line_total?:int}>  $specs
     */
    private function makeCompletedOrder(User $customer, array $specs = []): Order
    {
        $specs = $specs === [] ? [['qty' => 1, 'fulfilled' => 1]] : $specs;

        $subtotal = 0;
        $tax = 0;
        foreach ($specs as $spec) {
            $subtotal += (int) ($spec['unit_applied'] ?? 10000) * (int) ($spec['qty'] ?? 1);
            $tax += (int) ($spec['tax'] ?? 0);
        }

        $order = Order::query()->create([
            'order_number' => 'ORD-AR2R-'.uniqid(),
            'user_id' => $customer->id,
            'status' => OrderStatus::Completed,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $subtotal,
            'discount_minor' => 0,
            'tax_minor' => $tax,
            'delivery_fee_minor' => 0,
            'total_minor' => $subtotal + $tax,
            'placed_at' => now()->subDays(2),
            'completed_at' => now()->subDay(),
        ]);

        foreach ($specs as $spec) {
            OrderItem::query()->create([
                'order_id' => $order->id,
                'sellable_type' => 'product',
                'sellable_id' => 1,
                'sku' => 'LX-AR2R-'.uniqid(),
                'name_hy' => 'Վերադարձման ապրանք',
                'name_ru' => 'Товар для возврата',
                'quantity' => $spec['qty'] ?? 1,
                'fulfilled_qty' => $spec['fulfilled'] ?? 1,
                'unit_base_minor' => $spec['unit_base'] ?? 10000,
                'unit_applied_minor' => $spec['unit_applied'] ?? 10000,
                'line_discount_minor' => $spec['line_discount'] ?? 0,
                'cart_allocation_minor' => $spec['cart_allocation'] ?? 0,
                'tax_alloc_minor' => $spec['tax'] ?? 0,
                'line_total_minor' => $spec['line_total'] ?? 10000,
                'currency' => 'AMD',
            ]);
        }

        return $order->load('items');
    }

    private function makeCapturedIntent(Order $order, int $amountMinor): PaymentIntent
    {
        return PaymentIntent::query()->create([
            'order_id' => $order->id,
            'amount_minor' => $amountMinor,
            'collected_minor' => $amountMinor,
            'refunded_minor' => 0,
            'currency' => $order->currency,
            'method_code' => 'cash_on_delivery',
            'status' => 'captured',
            'expires_at' => now()->addDay(),
            'idempotency_key' => (string) Str::uuid(),
        ]);
    }

    private function makeCreatedIntent(Order $order): PaymentIntent
    {
        return PaymentIntent::query()->create([
            'order_id' => $order->id,
            'amount_minor' => 10000,
            'collected_minor' => 0,
            'refunded_minor' => 0,
            'currency' => 'AMD',
            'method_code' => 'cash_on_delivery',
            'status' => 'created',
            'expires_at' => now()->addDay(),
            'idempotency_key' => (string) Str::uuid(),
        ]);
    }

    /**
     * Drive the RMA to under_inspection with resellable dispositions recorded.
     * Returns the return request id.
     */
    private function openRmaThroughDisposition(User $customer, User $admin, Order $order, int $orderItemId, int $qty, string $resolution): int
    {
        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [['orderItemId' => $orderItemId, 'requestedQty' => $qty]],
                'resolutionRequested' => $resolution,
            ])
            ->assertCreated()->json('return.id');

        $this->authorizeAndReceive($admin, $returnId, $orderItemId, $qty);
        $returnItem = ReturnItem::query()->where('return_request_id', $returnId)->sole();
        $this->inspectForResale($admin, $returnId, $returnItem->id);
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/dispositions", [
            'dispositions' => [
                ['returnItemId' => $returnItem->id, 'dispositionType' => 'resellable', 'quantity' => $qty],
            ],
        ])->assertOk();

        return $returnId;
    }

    private function authorizeAndReceive(User $admin, int $returnId, int $orderItemId, int $qty): void
    {
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/authorize", ['approved' => true])->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/receipt", [
            'quantities' => [$orderItemId => $qty],
        ])->assertOk();
    }

    private function inspectForResale(User $admin, int $returnId, int $returnItemId): void
    {
        $this->actingAs($admin)->postJson("/api/v1/admin/returns/{$returnId}/inspection", [
            'items' => [
                ['returnItemId' => $returnItemId, 'condition' => 'good', 'result' => 'resellable'],
            ],
        ])->assertOk();
    }

    private function placeOrder(User $customer, int $productId, float $qty): int
    {
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => $qty,
        ])->assertCreated();

        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();

        return (int) $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ar2-place-'.uniqid(),
            'confirmed' => true,
        ])->assertCreated()->json('order.id');
    }

    private function createWarehouse(User $admin, string $code): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => $code,
            'name' => $code.' Warehouse',
            'isDefault' => true,
        ])->assertCreated()->json('id');
    }

    private function adjust(User $admin, int $warehouseId, int $productId, float $quantity, ?int $unitCost = null): void
    {
        $payload = [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $quantity,
        ];
        if ($unitCost !== null) {
            $payload['unitCost'] = $unitCost;
            $payload['currency'] = 'AMD';
        }

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', $payload)->assertCreated();
    }

    private function publishProduct(User $admin, string $sku): int
    {
        $categoryId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => 'Կատեգորիա', 'ru' => 'Категория'],
            'isPublished' => true,
        ])->assertCreated()->json('id');

        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => $sku,
            'name' => ['hy' => "Ապրանք {$sku}", 'ru' => "Товар {$sku}"],
            'price' => 10000,
            'categoryId' => $categoryId,
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Test Admin',
            'email' => 'admin-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }

    private function makeCustomer(): User
    {
        return User::query()->create([
            'name' => 'Test Customer',
            'email' => 'customer-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
    }
}
