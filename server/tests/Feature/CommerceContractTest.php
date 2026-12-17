<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Models\DeliveryMethod;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentIntent;
use App\Models\PaymentMethod;
use App\Models\ReturnItem;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V7 commerce contracts (payments, refunds,
 * returns, delivery). Drives the real HTTP stack so the enforced promises are
 * asserted exactly as the SPA and admin UI observe them: amounts always come
 * from the immutable order snapshot, confirmation is staff-only, refunds are
 * obligations not settlements, and the RMA lifecycle is explicit and auditable.
 */
final class CommerceContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    // ── Payment lifecycle (§05–§17) ──────────────────────────────────────────

    public function test_cash_payment_lifecycle_initiate_attempt_confirm_paid(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 'cash_on_delivery', 10000);

        // §12 — customer initiates the intent; amount comes from the order snapshot.
        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()
            ->assertJsonPath('intent.status', 'created')
            ->assertJsonPath('intent.amountMinor', 10000)
            ->json('intent.id');

        // §12 — staff opens a collection attempt.
        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()
            ->assertJsonPath('attempt.status', 'pending')
            ->assertJsonPath('attempt.amountMinor', 10000)
            ->json('attempt.id');

        // §08 — staff confirms cash collection; amount must match the obligation.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 10000])
            ->assertOk();

        // §13 — the order payment dimension lands on Paid.
        $order->refresh();
        $this->assertSame(OrderPaymentStatus::Paid, $order->payment_status);

        // §14 — an immutable ledger entry was appended.
        $this->assertDatabaseHas('payment_transactions', [
            'order_id' => $order->id,
            'type' => 'cash_collection',
            'amount_minor' => 10000,
            'status' => 'succeeded',
        ]);
    }

    public function test_cash_confirmation_rejects_wrong_amount(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 'cash_on_delivery', 10000);

        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()
            ->json('intent.id');

        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()
            ->json('attempt.id');

        // §08 — the collected amount must match the obligation exactly.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 5000])
            ->assertStatus(422);
    }

    public function test_customer_cannot_confirm_payment(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 'cash_on_delivery', 10000);

        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()
            ->json('intent.id');

        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()
            ->json('attempt.id');

        // §08 — confirmation is NEVER customer work.
        $this->actingAs($customer)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 10000])
            ->assertForbidden();
    }

    // ── Refund lifecycle (§38–§40) ───────────────────────────────────────────

    public function test_refund_lifecycle_obligation_approve_execute(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 'cash_on_delivery', 10000);
        $this->seedCashPaymentMethod();
        $this->makeCapturedIntent($order, 10000);

        // §39 — admin creates a refund obligation; no money moves here.
        $refundId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 5000,
            ])
            ->assertCreated()
            ->assertJsonPath('refund.status', 'requested')
            ->assertJsonPath('refund.amountMinor', 5000)
            ->json('refund.id');

        // §39 — approval moves to pending_execution; still no money movement.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/approve")
            ->assertOk()
            ->assertJsonPath('refund.status', 'pending_execution');

        // §40 — execution is explicit and writes the ledger.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertOk()
            ->assertJsonPath('refund.status', 'succeeded');

        // §38 — the intent's refunded counter is updated.
        $intent = PaymentIntent::query()->where('order_id', $order->id)->sole();
        $this->assertSame(5000, $intent->refunded_minor);

        // §14 — a refund ledger entry was appended.
        $this->assertDatabaseHas('payment_transactions', [
            'order_id' => $order->id,
            'type' => 'refund',
            'amount_minor' => 5000,
        ]);
    }

    public function test_refund_exceeding_eligible_funds_is_refused(): void
    {
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 'cash_on_delivery', 10000);
        $this->seedCashPaymentMethod();
        $this->makeCapturedIntent($order, 10000);

        // §38 — cumulative refunds never exceed eligible captured funds.
        $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 20000,
            ])
            ->assertStatus(422);
    }

    public function test_manager_cannot_execute_refund(): void
    {
        $manager = $this->makeManager();
        $admin = $this->makeAdmin();
        $order = $this->makeOrder($this->makeCustomer(), 'cash_on_delivery', 10000);
        $this->seedCashPaymentMethod();
        $this->makeCapturedIntent($order, 10000);

        $refundId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 5000,
            ])
            ->assertCreated()
            ->json('refund.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/refunds/{$refundId}/approve")->assertOk();

        // §40 — money execution is behind the admin-only returns.refund grant.
        $this->actingAs($manager)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertForbidden();
    }

    // ── Return lifecycle (§32–§43) ───────────────────────────────────────────

    public function test_return_lifecycle_request_authorize_receipt_inspect_dispose_complete(): void
    {
        $customer = $this->makeCustomer();
        $admin = $this->makeAdmin();
        $order = $this->makeCompletedOrderWithItems($customer);
        $this->makeCapturedIntent($order, 10000);
        $orderItem = $order->items->first();

        // §34 — customer creates the RMA request.
        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                ],
                'resolutionRequested' => 'refund',
            ])
            ->assertCreated()
            ->assertJsonPath('return.status', 'pending_review')
            ->json('return.id');

        // §35 — admin authorizes with explicit per-item quantity.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/authorize", [
                'approved' => true,
                'approvedQuantities' => [$orderItem->id => 1],
            ])
            ->assertOk()
            ->assertJsonPath('return.status', 'awaiting_receipt');

        // §36 — admin records physical receipt.
        $returnItem = ReturnItem::query()->where('return_request_id', $returnId)->sole();
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/receipt", [
                'quantities' => [$orderItem->id => 1],
            ])
            ->assertOk()
            ->assertJsonPath('return.status', 'received');

        // §36 — admin records inspection. `overall_notes` is a json column while the
        // request takes one plain string, so the boundary must shape it: handing the
        // raw string to ReturnEngine::recordInspection() is a TypeError, i.e. a 500
        // on a verb the RMA console calls. This asserts the round-trip, not just the 200.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/inspection", [
                'items' => [
                    [
                        'returnItemId' => $returnItem->id,
                        'condition' => 'good',
                        'result' => 'resellable',
                    ],
                ],
                'overallNotes' => 'Seals intact, packaging sound.',
            ])
            ->assertOk()
            ->assertJsonPath('return.status', 'under_inspection')
            ->assertJsonPath('return.inspections.0.overallNotes.summary', 'Seals intact, packaging sound.');

        // §36/§37 — admin records dispositions.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/dispositions", [
                'dispositions' => [
                    [
                        'returnItemId' => $returnItem->id,
                        'dispositionType' => 'resellable',
                        'quantity' => 1,
                    ],
                ],
            ])
            ->assertOk()
            // V8.3.2 §2 — RestockReturnItems never restocks a row twice, so the console
            // has to see which ones already moved. The projection carries the stamp, and
            // a fresh disposition has none.
            ->assertJsonPath('return.dispositions.0.restockedAt', null);

        // §32 — admin completes the RMA; refund obligation is raised.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/returns/{$returnId}/complete")
            ->assertOk()
            ->assertJsonPath('return.status', 'completed');

        // §39 — the refund obligation was created.
        $this->assertDatabaseHas('refunds', [
            'order_id' => $order->id,
            'return_request_id' => $returnId,
            'source' => 'customer_return',
            'status' => 'requested',
        ]);
    }

    public function test_customer_cannot_see_other_customers_returns(): void
    {
        $customer1 = $this->makeCustomer();
        $customer2 = $this->makeCustomer();
        $order = $this->makeCompletedOrderWithItems($customer1);
        $orderItem = $order->items->first();

        $returnId = $this->actingAs($customer1)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                ],
            ])
            ->assertCreated()
            ->json('return.id');

        // §30 — customer2 cannot see customer1's RMA.
        $this->actingAs($customer2)
            ->getJson("/api/v1/account/returns/{$returnId}")
            ->assertForbidden();
    }

    public function test_return_eligibility_reflects_window_and_state(): void
    {
        $customer = $this->makeCustomer();
        $order = $this->makeCompletedOrderWithItems($customer);

        $this->actingAs($customer)
            ->getJson("/api/v1/account/orders/{$order->id}/return-eligibility")
            ->assertOk()
            ->assertJsonPath('eligible', true);
    }

    public function test_customer_can_cancel_own_return_before_receipt(): void
    {
        $customer = $this->makeCustomer();
        $order = $this->makeCompletedOrderWithItems($customer);
        $orderItem = $order->items->first();

        $returnId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/returns", [
                'returnType' => 'commercial',
                'reasonCode' => 'changed_mind',
                'items' => [
                    ['orderItemId' => $orderItem->id, 'requestedQty' => 1],
                ],
            ])
            ->assertCreated()
            ->json('return.id');

        // §35 — customer may cancel before receipt.
        $this->actingAs($customer)
            ->postJson("/api/v1/account/returns/{$returnId}/cancel", ['reason' => 'changed_mind'])
            ->assertOk()
            ->assertJsonPath('return.status', 'cancelled');
    }

    // ── Delivery oversight (§18–§24) ─────────────────────────────────────────

    public function test_admin_delivery_methods_endpoint_returns_seeded_methods(): void
    {
        $admin = $this->makeAdmin();
        $this->seedDeliveryMethod();

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/delivery/methods')
            ->assertOk()
            ->assertJsonStructure(['methods']);
    }

    public function test_customer_is_refused_on_admin_delivery_surfaces(): void
    {
        $customer = $this->makeCustomer();

        $this->actingAs($customer)
            ->getJson('/api/v1/admin/delivery/methods')
            ->assertForbidden();
    }

    // ─── Helpers ───────────────────────────────────────────────────────────────

    private function seedCashPaymentMethod(): void
    {
        PaymentMethod::query()->updateOrCreate(
            ['code' => 'cash_on_delivery'],
            [
                'kind' => 'offline',
                'provider' => 'cash',
                'name_hy' => ['hy' => 'Կանխիվ վճարում առաքման ժամանակ'],
                'name_ru' => ['ru' => 'Наличный расчёт при доставке'],
                'is_active' => true,
                'display_order' => 1,
            ],
        );
    }

    private function seedDeliveryMethod(): void
    {
        DeliveryMethod::query()->updateOrCreate(
            ['code' => 'courier_yerevan'],
            [
                'kind' => 'courier',
                'name_hy' => ['hy' => 'Կուրյեր Երևանում'],
                'name_ru' => ['ru' => 'Курьер в Ереване'],
                'is_active' => true,
                'display_order' => 1,
            ],
        );
    }

    private function makeOrder(User $customer, string $paymentMethod, int $totalMinor): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-TEST-'.uniqid(),
            'user_id' => $customer->id,
            'status' => OrderStatus::Pending,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => OrderDeliveryStatus::None,
            'payment_method' => $paymentMethod,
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
            'sku' => 'LX-TEST-'.uniqid(),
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

    private function makeCompletedOrderWithItems(User $customer): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-RET-'.uniqid(),
            'user_id' => $customer->id,
            'status' => OrderStatus::Completed,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => 10000,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => 10000,
            'placed_at' => now()->subDays(2),
            'completed_at' => now()->subDay(),
        ]);

        OrderItem::query()->create([
            'order_id' => $order->id,
            'sellable_type' => 'product',
            'sellable_id' => 1,
            'sku' => 'LX-RET-'.uniqid(),
            'name_hy' => 'Վերադարձման ապրանք',
            'name_ru' => 'Товар для возврата',
            'quantity' => 1,
            'fulfilled_qty' => 1,
            'unit_base_minor' => 10000,
            'unit_applied_minor' => 10000,
            'line_discount_minor' => 0,
            'cart_allocation_minor' => 0,
            'tax_alloc_minor' => 0,
            'line_total_minor' => 10000,
            'currency' => 'AMD',
        ]);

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

    private function makeManager(): User
    {
        $manager = User::query()->create([
            'name' => 'Test Manager',
            'email' => 'manager-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $manager->roles()->attach(Role::query()->where('name', 'manager')->firstOrFail()->id);

        return $manager->refresh();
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
