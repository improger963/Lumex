<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Models\CustomerProfile;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentIntent;
use App\Models\PaymentTransaction;
use App\Models\Refund;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Contract coverage for the CRM surface and the REFUND FACTS that Phase 03
 * keeps: refunds are money records, not journal postings. The accounting-bound
 * halves of this suite (revenue/COGS reversal entries) were retired together
 * with the double-entry console; what remains pins that an executed refund
 * writes its own ledger row, updates the intent's refunded total and is
 * counted honestly in the customer directory and reports.
 */
final class CustomerRefundCrmContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    // ── refund facts (no accounting engine) ──────────────────────────────────

    public function test_executed_refund_writes_its_ledger_row_and_updates_the_intent(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeCapturedIntent($order, 12000);

        $refundId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 4000,
            ])
            ->assertCreated()->json('refund.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/refunds/{$refundId}/approve")->assertOk();
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/refunds/{$refundId}/execute", ['executionMethod' => 'manual_cash'])
            ->assertOk()
            ->assertJsonPath('refund.status', 'succeeded');

        // The refund row + its payment ledger entry are the authoritative facts.
        $this->assertSame(4000, (int) Refund::query()->findOrFail($refundId)->amount_minor);
        $this->assertSame(1, PaymentTransaction::query()
            ->where('idempotency_key', 'refund_execution:'.$refundId)->count());
        $this->assertSame(4000, (int) PaymentIntent::query()->where('order_id', $order->id)->sole()->refunded_minor);
    }

    public function test_refunds_never_exceed_the_collected_funds(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeCapturedIntent($order, 12000);

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/refunds', [
                'orderId' => $order->id,
                'source' => 'cancellation',
                'amountMinor' => 13000,
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'REFUND_EXCEEDS_ELIGIBLE_FUNDS');

        $this->assertSame(0, Refund::query()->where('order_id', $order->id)->count());
    }

    // ── §3 CRM surface ───────────────────────────────────────────────────────

    public function test_admin_records_note_and_profile_contact_stamp_updates(): void
    {
        $manager = $this->staffUser('admin');
        $customer = $this->makeCustomer();
        CustomerProfile::query()->create(['user_id' => $customer->id, 'preferences' => []]);

        $response = $this->actingAs($manager)->postJson('/api/v1/admin/crm/customers/'.$customer->id.'/notes', [
            'kind' => 'call',
            'body' => 'Discussed wholesale pricing for Q1.',
        ]);

        $response->assertCreated()->assertJsonPath('data.kind', 'call');

        $this->assertNotNull(
            CustomerProfile::where('user_id', $customer->id)->value('last_contacted_at'),
            'Any CRM contact activity must refresh the profile stamp.',
        );
    }

    public function test_crm_and_reports_denied_without_customer_or_orders_grant(): void
    {
        $customer = $this->makeCustomer();
        $this->actingAs($customer)->getJson('/api/v1/admin/crm/customers')->assertForbidden();
        // Phase 03 — the sales report rides the `orders` capability; a plain
        // customer holds neither grant.
        $this->actingAs($customer)->getJson('/api/v1/admin/reports/sales')->assertForbidden();
    }

    public function test_customer_directory_offers_only_role_backed_customers(): void
    {
        $manager = $this->staffUser('admin');
        $shopper = $this->makeCustomer();
        $shopper->roles()->attach(Role::query()->where('name', 'customer')->firstOrFail()->id);

        // V8.3.3 §6 — the picker must serve ids that exist on the server, so it
        // walks the customer role and never offers a staff account.
        $items = $this->actingAs($manager)->getJson('/api/v1/admin/crm/customers')
            ->assertOk()
            ->json('items');
        $ids = array_column($items, 'id');

        $this->assertContains($shopper->id, $ids);
        $this->assertNotContains($manager->id, $ids);

        $this->actingAs($manager)->getJson('/api/v1/admin/crm/customers?q=nobody-matches-this')
            ->assertOk()
            ->assertJsonCount(0, 'items');
    }

    public function test_customer_directory_overview_aggregates_only_real_order_rows(): void
    {
        $manager = $this->staffUser('admin');
        $customer = $this->makeCustomer();
        CustomerProfile::query()->create(['user_id' => $customer->id, 'preferences' => []]);
        $this->makeOrder($customer);

        $cancelled = $this->makeOrder($customer);
        $cancelled->update(['status' => OrderStatus::Cancelled]);

        // Phase 04 §2 — the retired profile-classification endpoint is gone;
        // the directory overview carries the same honest aggregates.
        $this->actingAs($manager)
            ->getJson('/api/v1/admin/crm/directory/overview?id=acc:'.$customer->id)
            ->assertOk()
            ->assertJsonPath('data.userId', (string) $customer->id)
            ->assertJsonPath('data.accountStatus', 'active')
            // Cancelled orders never inflate the count — the directory only
            // aggregates real, non-cancelled order rows.
            ->assertJsonPath('data.orderCount', 1)
            ->assertJsonPath('data.deliveredCount', 1);
    }

    // ── §8 single sales report ───────────────────────────────────────────────

    public function test_sales_report_separates_order_value_collected_money_and_unknown_cost(): void
    {
        $admin = $this->staffUser('admin');

        // Completed 12000 with a known 3000×2 cost snapshot.
        $costed = $this->makeOrder($this->makeCustomer());
        OrderItem::query()->where('order_id', $costed->id)->update(['cost_minor' => 3000, 'fulfilled_qty' => 2]);

        // Completed 9000 whose fulfilled line never got a cost snapshot.
        $uncosted = $this->makeOrder($this->makeCustomer());
        $uncosted->update(['total_minor' => 9000]);
        OrderItem::query()->where('order_id', $uncosted->id)->update(['cost_minor' => null, 'fulfilled_qty' => 1]);

        // Cancelled orders count separately and carry no fulfilled cost.
        $cancelled = $this->makeOrder($this->makeCustomer());
        $cancelled->update(['status' => OrderStatus::Cancelled]);
        OrderItem::query()->where('order_id', $cancelled->id)->update(['fulfilled_qty' => 0]);

        $this->makeCapturedIntent($costed, 12000);
        Refund::query()->create([
            'order_id' => $costed->id, 'source' => 'return', 'amount_minor' => 2000,
            'currency' => 'AMD', 'status' => 'succeeded', 'executed_at' => now(),
            'idempotency_key' => 'sr-test:'.$costed->id,
        ]);

        $report = $this->actingAs($admin)->getJson('/api/v1/admin/reports/sales?range=month')
            ->assertOk()
            ->assertJsonPath('margin.isNetBusinessProfit', false)
            ->assertJsonPath('margin.basis', 'completed-sales-with-known-cost');

        // Order value vs completed sales vs cancelled — three different truths.
        $this->assertSame(3, (int) $report->json('orders.count'));
        $this->assertSame(33000, (int) $report->json('orders.valueMinor'));
        $this->assertSame(2, (int) $report->json('orders.completedCount'));
        $this->assertSame(21000, (int) $report->json('orders.completedSalesMinor'));
        $this->assertSame(1, (int) $report->json('orders.cancelledCount'));
        $this->assertSame(12000, (int) $report->json('orders.cancelledValueMinor'));

        // Collected money comes from real transactions, not order totals.
        $this->assertSame(12000, (int) $report->json('collected.paymentsReceivedMinor'));
        $this->assertSame(2000, (int) $report->json('collected.refundsMinor'));
        $this->assertSame(10000, (int) $report->json('collected.netCollectedMinor'));

        // Unknown cost is excluded from the margin basis — never priced at zero.
        $this->assertSame(6000, (int) $report->json('cost.cogsMinor'));
        $this->assertSame(1, (int) $report->json('cost.unknownCostLineCount'));
        $this->assertSame(9000, (int) $report->json('cost.unknownCostSalesMinor'));
        $this->assertSame(6000, (int) $report->json('margin.grossProductProfitMinor'));
        $this->assertSame(50.0, (float) $report->json('margin.grossMarginPercent'));

        // Best sellers aggregate on the frozen SKU snapshot.
        $this->assertSame('LX-RF'.$this->skuSuffix($costed), (string) $report->json('bestSellers.0.sku'));
        $this->assertSame(2.0, (float) $report->json('bestSellers.0.unitsSold'));

        // The daily breakdown is opt-in and shares the same order population.
        $report->assertJsonPath('daily', null);
        $daily = $this->actingAs($admin)
            ->getJson('/api/v1/admin/reports/sales?range=month&granularity=day')
            ->assertOk()
            ->json('daily');
        $today = now(config('lumex.business_timezone'))->toDateString();
        $byDay = [];
        foreach ($daily ?? [] as $row) {
            $byDay[$row['date']] = $row;
        }
        $this->assertArrayHasKey($today, $byDay);
        $this->assertSame(3, (int) $byDay[$today]['orders']);
        $this->assertSame(21000, (int) $byDay[$today]['completedSalesMinor']);
        // The series never runs past today into the still-open rest of the month.
        $this->assertSame($today, end($daily)['date']);
    }

    public function test_sales_report_custom_window_is_inclusive_and_preserves_null_margin(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        OrderItem::query()->where('order_id', $order->id)->update(['cost_minor' => null]);

        $today = now()->toDateString();
        $this->actingAs($admin)->getJson("/api/v1/admin/reports/sales?range=custom&from={$today}&to={$today}")
            ->assertOk()
            ->assertJsonPath('orders.count', 1)
            // A fully uncosted window has NO profit basis — null, not zero.
            ->assertJsonPath('margin.grossMarginPercent', null)
            // Units sold are still real — best sellers do not depend on cost.
            ->assertJsonCount(1, 'bestSellers');

        $yesterday = now()->subMonth()->toDateString();
        $this->actingAs($admin)->getJson("/api/v1/admin/reports/sales?range=custom&from={$yesterday}&to={$yesterday}")
            ->assertOk()
            ->assertJsonPath('orders.count', 0)
            ->assertJsonPath('collected.netCollectedMinor', 0);
    }

    // ── Phase 04 §1 — confidential profit blocks ────────────────────────────

    public function test_sales_report_redacts_cost_and_margin_without_reports_profit_grant(): void
    {
        // A manager holds `orders` (the report opens) but NOT the admin-only
        // `reports.profit` — the confidential blocks must be absent from the
        // response itself, not merely hidden by the client.
        $manager = $this->staffUser('manager');
        $order = $this->makeOrder($this->makeCustomer());
        OrderItem::query()->where('order_id', $order->id)->update(['cost_minor' => 3000]);
        $this->makeCapturedIntent($order, 12000);

        $redacted = $this->actingAs($manager)->getJson('/api/v1/admin/reports/sales?range=month')
            ->assertOk()
            ->assertJsonPath('profitVisible', false)
            ->assertJsonMissingPath('cost')
            ->assertJsonMissingPath('margin');

        // The non-confidential facts still ride the `orders` grant.
        $this->assertSame(1, (int) $redacted->json('orders.count'));
        $this->assertSame(12000, (int) $redacted->json('collected.paymentsReceivedMinor'));
        $this->assertCount(1, $redacted->json('bestSellers'));

        // An admin holds `reports.profit` (Permission::all via the seeder) and
        // receives the full payload.
        $admin = $this->staffUser('admin');
        $this->actingAs($admin)->getJson('/api/v1/admin/reports/sales?range=month')
            ->assertOk()
            ->assertJsonPath('profitVisible', true)
            ->assertJsonPath('cost.cogsMinor', 3000)
            ->assertJsonPath('margin.grossProductProfitMinor', 9000);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** The uniqid tail of an order's generated SKU (helper rows use 'LX-RF+'). */
    private function skuSuffix(Order $order): string
    {
        return substr((string) $order->items->first()->sku, strlen('LX-RF'));
    }

    private function staffUser(string $role): User
    {
        $user = User::query()->create([
            'name' => ucfirst($role).' User',
            'email' => $role.'+'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $user->roles()->attach(Role::query()->where('name', $role)->firstOrFail()->id);

        return $user->refresh();
    }

    private function makeCustomer(): User
    {
        return User::query()->create([
            'name' => 'Shopper',
            'email' => 'shopper+'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
    }

    private function makeOrder(User $customer): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-RF+'.uniqid(),
            'user_id' => $customer->id,
            'status' => OrderStatus::Completed,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => 10000,
            'discount_minor' => 0,
            'tax_minor' => 2000,
            'delivery_fee_minor' => 0,
            'total_minor' => 12000,
            'placed_at' => now(),
        ]);

        OrderItem::query()->create([
            'order_id' => $order->id,
            'sellable_type' => 'product',
            'sellable_id' => 1,
            'sku' => 'LX-RF+'.uniqid(),
            'name_hy' => 'Test item',
            'name_ru' => 'Test item',
            'quantity' => 1,
            'fulfilled_qty' => 1,
            'unit_base_minor' => 10000,
            'unit_applied_minor' => 10000,
            'line_discount_minor' => 0,
            'cart_allocation_minor' => 0,
            'tax_alloc_minor' => 2000,
            'line_total_minor' => 10000,
            'currency' => 'AMD',
        ]);

        return $order->load('items');
    }

    /**
     * A captured intent is what makes money refundable — the RefundEngine
     * fences obligations against collected funds minus open claims.
     */
    private function makeCapturedIntent(Order $order, int $collected): PaymentIntent
    {
        $intent = PaymentIntent::query()->create([
            'order_id' => $order->id,
            'method_code' => 'cash_on_delivery',
            'status' => 'captured',
            'amount_minor' => $collected,
            'collected_minor' => $collected,
            'refunded_minor' => 0,
            'currency' => 'AMD',
            'expires_at' => now()->addDay(),
            'idempotency_key' => (string) Str::uuid(),
        ]);

        PaymentTransaction::query()->create([
            'payment_intent_id' => $intent->id,
            'order_id' => $order->id,
            'type' => 'capture',
            'status' => 'succeeded',
            'amount_minor' => $collected,
            'currency' => 'AMD',
            'idempotency_key' => 'test-capture:'.$intent->id.':'.uniqid(),
        ]);

        return $intent;
    }
}
