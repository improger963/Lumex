<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\PostingDirection;
use App\Enums\PostingJobStatus;
use App\Models\ChartOfAccount;
use App\Models\CustomerProfile;
use App\Models\CustomerReceivable;
use App\Models\FinancialAccount;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialMovement;
use App\Models\FinancialPostingJob;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Models\Role;
use App\Models\User;
use App\Services\Finance\Integration\ReceivableLedger;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Contract coverage for Backend V8.3.2 — customer refund/return accounting (§2),
 * the practical CRM surface (§3) and authoritative reports (§4).
 *
 * The refund tests pin the core promises: only EXECUTED refunds post, revenue is
 * only reversed up to what was recognized, the un-recognized remainder unwinds the
 * advance liability, and restock COGS reversals derive from historical cost only.
 */
final class CustomerRefundCrmContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    // ── §2 refund accounting ─────────────────────────────────────────────────

    public function test_executed_refund_reverses_recognized_revenue_and_tax(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeReceivable($order, recognized: 12000, merch: 10000, tax: 2000, delivery: 0);
        $refund = $this->makeRefund($order, 6000, 'manual_cash');

        app(ReceivableLedger::class)->onRefundExecuted($refund, $admin);

        $entry = $this->entry('refund:'.$refund->id.':executed');
        $this->assertLine($entry, PostingDirection::Debit, '4010', 5000);  // 6000 × 10000/12000
        $this->assertLine($entry, PostingDirection::Debit, '2110', 1000);  // 6000 × 2000/12000
        $this->assertLine($entry, PostingDirection::Credit, '1010', 6000); // cash out
        $this->assertSame(6000, (int) $entry->lines->sum(fn ($l) => $l->direction === PostingDirection::Debit ? $l->amount_minor : 0));

        $this->assertSame(6000, (int) CustomerReceivable::where('order_id', $order->id)->value('refunded_minor'));
    }

    public function test_unrecognized_refund_settles_against_advance_not_revenue(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeReceivable($order, recognized: 0, merch: 0, tax: 0, delivery: 0);
        $refund = $this->makeRefund($order, 5000, 'manual_bank');

        app(ReceivableLedger::class)->onRefundExecuted($refund, $admin);

        $entry = $this->entry('refund:'.$refund->id.':executed');
        $this->assertLine($entry, PostingDirection::Debit, '2120', 5000); // advance unwound
        $this->assertLine($entry, PostingDirection::Credit, '1020', 5000); // bank out
        $this->assertTrue($entry->lines->every(
            fn ($l) => $l->account?->code !== '4010',
        ), 'No revenue may be reversed when none was recognized.');
    }

    public function test_cumulative_refunds_never_over_reverse_recognized_revenue(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeReceivable($order, recognized: 5000, merch: 5000, tax: 0, delivery: 0);

        $first = $this->makeRefund($order, 4000, 'manual_cash');
        $second = $this->makeRefund($order, 4000, 'manual_cash');

        app(ReceivableLedger::class)->onRefundExecuted($first, $admin);
        app(ReceivableLedger::class)->onRefundExecuted($second, $admin);

        // First reverses 4000 of revenue; second may only touch the remaining 1000,
        // the other 3000 settles against the advance liability.
        $secondEntry = $this->entry('refund:'.$second->id.':executed');
        $this->assertLine($secondEntry, PostingDirection::Debit, '4010', 1000);
        $this->assertLine($secondEntry, PostingDirection::Debit, '2120', 3000);
        $this->assertLine($secondEntry, PostingDirection::Credit, '1010', 4000);

        $this->assertSame(5000, (int) CustomerReceivable::where('order_id', $order->id)->value('refunded_minor'));
    }

    public function test_restock_reverses_cogs_at_historical_cost_and_skips_unknown_cost(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $rma = $this->makeReturnRequest($order);

        // Audit F30 — the reversal is keyed per disposition, never on a running total.
        app(ReceivableLedger::class)->onReturnRestocked($rma, 8000, $admin, 'rma:'.$rma->id.':restock_disp:1');
        $entry = $this->entry('rma:'.$rma->id.':restock_disp:1');
        $this->assertLine($entry, PostingDirection::Debit, '1210', 8000);
        $this->assertLine($entry, PostingDirection::Credit, '5000', 8000);

        // §08 — zero/unknown cost never posts rather than fabricating a number.
        app(ReceivableLedger::class)->onReturnRestocked($rma, 0, $admin, 'rma:'.$rma->id.':restock_disp:2');
        $this->assertSame(1, FinancialPostingJob::where('source_event_id', 'like', 'rma:'.$rma->id.'%')->count());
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

    public function test_followup_lifecycle_and_overdue_filter(): void
    {
        $manager = $this->staffUser('admin');
        $customer = $this->makeCustomer();

        $created = $this->actingAs($manager)->postJson('/api/v1/admin/crm/followups', [
            'customer_id' => $customer->id,
            'kind' => 'quote',
            'subject' => 'Send wholesale quote',
            'due_at' => now()->subDay()->toDateString(),
        ])->assertCreated()->json('data.id');

        // Overdue filter finds it before completion.
        $overdue = $this->actingAs($manager)->getJson('/api/v1/admin/crm/followups?overdue=1')
            ->assertOk()->json('items');
        $this->assertCount(1, $overdue);
        $this->assertTrue($overdue[0]['is_overdue']);

        // Completion is an explicit authorized act.
        $this->actingAs($manager)->patchJson('/api/v1/admin/crm/followups/'.$created, [
            'status' => 'completed',
        ])->assertOk()->assertJsonPath('data.status', 'completed');

        $this->actingAs($manager)->getJson('/api/v1/admin/crm/followups?overdue=1')
            ->assertOk()->assertJsonCount(0, 'items');
    }

    public function test_crm_and_reports_denied_without_customer_or_finance_grant(): void
    {
        $customer = $this->makeCustomer();
        $this->actingAs($customer)->getJson('/api/v1/admin/crm/followups')->assertForbidden();
        $this->actingAs($customer)->getJson('/api/v1/admin/finance/reports/profit')->assertForbidden();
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

    public function test_customer_profile_aggregates_only_real_order_rows(): void
    {
        $manager = $this->staffUser('admin');
        $customer = $this->makeCustomer();
        CustomerProfile::query()->create(['user_id' => $customer->id, 'preferences' => []]);
        $this->makeOrder($customer);

        $cancelled = $this->makeOrder($customer);
        $cancelled->update(['status' => OrderStatus::Cancelled]);

        $this->actingAs($manager)->getJson('/api/v1/admin/crm/customers/'.$customer->id.'/profile')
            ->assertOk()
            ->assertJsonPath('data.user_id', $customer->id)
            ->assertJsonPath('data.order_count', 1)
            ->assertJsonPath('data.lifetime_value_minor', 12000);
    }

    // ── §4 reports ───────────────────────────────────────────────────────────

    public function test_profit_report_aggregates_real_ledger_rows_only(): void
    {
        $admin = $this->staffUser('admin');
        $order = $this->makeOrder($this->makeCustomer());
        $this->makeReceivable($order, recognized: 12000, merch: 10000, tax: 2000, delivery: 0, cogs: 7000);

        $this->actingAs($admin)->getJson('/api/v1/admin/finance/reports/profit')
            ->assertOk()
            ->assertJsonPath('revenue_minor', 10000)
            ->assertJsonPath('tax_minor', 2000)
            ->assertJsonPath('cogs_minor', 7000)
            ->assertJsonPath('gross_profit_minor', 3000);
    }

    public function test_cash_flow_report_excludes_voided_movements(): void
    {
        $admin = $this->staffUser('admin');
        $income = $this->makeMovement($admin, 'income', 9000, now()->toDateString(), 'recorded');
        $this->makeMovement($admin, 'expense', 5000, now()->toDateString(), 'voided');
        $this->makeMovement($admin, 'income', 1500, now()->toDateString(), 'recorded');

        $response = $this->actingAs($admin)->getJson('/api/v1/admin/finance/reports/cash-flow')->assertOk();

        $response->assertJsonPath('income_minor', 10500);
        $response->assertJsonPath('expense_minor', 0);
        $response->assertJsonPath('net_minor', 10500);
        $this->assertNotNull($income->id);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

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

    private function makeReceivable(
        Order $order,
        int $recognized,
        int $merch,
        int $tax,
        int $delivery,
        int $cogs = 0,
    ): CustomerReceivable {
        return CustomerReceivable::query()->create([
            'order_id' => $order->id,
            'order_number' => $order->order_number,
            'customer_id' => $order->user_id,
            'currency' => 'AMD',
            'recognized_minor' => $recognized,
            'merchandise_minor' => $merch,
            'tax_minor' => $tax,
            'delivery_minor' => $delivery,
            'cogs_minor' => $cogs,
            'advanced_minor' => $recognized,
            'allocated_minor' => $recognized,
            'refunded_minor' => 0,
        ]);
    }

    private function makeRefund(Order $order, int $amount, string $executionMethod): Refund
    {
        return Refund::query()->create([
            'order_id' => $order->id,
            'source' => 'customer_return',
            'amount_minor' => $amount,
            'currency' => 'AMD',
            'status' => 'succeeded',
            'execution_method' => $executionMethod,
            'idempotency_key' => 'test-'.uniqid((string) $amount, true),
            'executed_at' => now(),
        ]);
    }

    private function makeReturnRequest(Order $order): ReturnRequest
    {
        return ReturnRequest::query()->create([
            'order_id' => $order->id,
            'user_id' => $order->user_id,
            'rma_number' => 'RMA-'.strtoupper(substr(uniqid(), -6)),
            'status' => 'under_inspection',
            'return_type' => 'refund',
            'reason_code' => 'defective',
            'resolution_requested' => 'refund',
        ]);
    }

    private function makeMovement(User $actor, string $direction, int $amount, string $date, string $status): FinancialMovement
    {
        $ledger = ChartOfAccount::where('code', $direction === 'income' ? '1010' : '6010')->firstOrFail();
        $account = FinancialAccount::query()->firstOrCreate(
            ['code' => 'TST-'.$direction],
            [
                'name_en' => ['en' => 'Test account'],
                'name_hy' => ['hy' => 'Test account'],
                'name_ru' => ['ru' => 'Test account'],
                'kind' => $direction === 'income' ? 'cash' : 'bank',
                'currency' => 'AMD',
                'ledger_account_id' => $ledger->id,
                'is_active' => true,
            ],
        );

        return FinancialMovement::query()->create([
            'movement_number' => 'MOV-TEST-'.uniqid($direction, true).'-'.random_int(1000, 9999),
            'direction' => $direction,
            'financial_account_id' => $account->id,
            'amount_minor' => $amount,
            'currency' => 'AMD',
            'occurred_at' => $date,
            'status' => $status,
            'recorded_by' => $actor->id,
            'notes' => 'contract test movement',
        ]);
    }

    private function entry(string $sourceEventId): FinancialJournalEntry
    {
        $job = FinancialPostingJob::where('source_event_id', $sourceEventId)->firstOrFail();
        if ($job->status !== PostingJobStatus::Posted) {
            $status = $job->status instanceof PostingJobStatus ? $job->status->value : (string) $job->status;
            $this->fail("Posting job not settled: status={$status} last_error=".json_encode($job->last_error));
        }

        return FinancialJournalEntry::with('lines.account')->findOrFail($job->journal_entry_id);
    }

    private function assertLine(FinancialJournalEntry $entry, PostingDirection $direction, string $accountCode, int $amount): void
    {
        $line = $entry->lines->first(
            fn ($l) => $l->direction === $direction && $l->account?->code === $accountCode,
        );
        $this->assertNotNull($line, "Expected {$direction->value} line on account {$accountCode}.");
        $this->assertSame($amount, (int) $line->amount_minor, "{$direction->value} {$accountCode} amount mismatch.");
    }
}
