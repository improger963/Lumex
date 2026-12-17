<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\FinancialPostingType;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\PostingDirection;
use App\Enums\PostingJobStatus;
use App\Models\CustomerReceivable;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialPostingJob;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Role;
use App\Models\User;
use App\Services\Finance\Integration\ReceivableLedger;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Tests\TestCase;

/**
 * Contract coverage for the Backend V8.2 CUSTOMER REVENUE CYCLE — revenue
 * recognition (§04), COGS (§08), customer receivables (§05) and advance settlement
 * (§06 / §07) via {@see ReceivableLedger}.
 *
 * It asserts the integration promises that matter: revenue and COGS land ONLY at the
 * transfer-of-control boundary (never at order creation or on payment receipt);
 * partial fulfilment recognises the exact increment and never double-counts; received
 * advances settle a recognised receivable without touching cash or revenue again; a
 * zero/unknown cost is never substituted into COGS; and an unmapped account fails
 * closed (intent parked, no entry) while the domain record still survives.
 */
final class RevenueRecognitionContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    // ── §04 / §08 recognition at fulfilment ────────────────────────────────────

    public function test_fulfilment_recognises_revenue_and_cogs_at_the_boundary(): void
    {
        $order = $this->makeOrder(deliveryFee: 800, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 10_000, 'tax' => 1_500],
        ]);

        $this->ledger()->onFulfilled($order, issuedCostMinor: 4_000, actor: $this->admin());

        $rev = $this->entry('order:'.$order->id.':revenue:12300');
        $this->assertSame(12_300, (int) $rev->total_debit_minor);
        $this->assertLine($rev, PostingDirection::Debit, '1110', 12_300);   // AR
        $this->assertLine($rev, PostingDirection::Credit, '4010', 10_000);  // sales
        $this->assertLine($rev, PostingDirection::Credit, '2110', 1_500);   // tax
        $this->assertLine($rev, PostingDirection::Credit, '4020', 800);     // delivery

        $cogs = $this->entry('order:'.$order->id.':cogs:4000');
        $this->assertLine($cogs, PostingDirection::Debit, '5000', 4_000);
        $this->assertLine($cogs, PostingDirection::Credit, '1210', 4_000);

        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(12_300, $r->recognized_minor);
        $this->assertSame(4_000, $r->cogs_minor);
    }

    public function test_partial_fulfilment_recognises_the_increment_and_never_double_posts(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 2, 'fulfilled' => 1, 'line_total' => 10_000, 'tax' => 0],
        ]);

        $this->ledger()->onFulfilled($order, 0, $this->admin());
        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(5_000, $r->recognized_minor); // half of the line

        // Second unit ships → only the delta is recognised.
        $order->items()->update(['fulfilled_qty' => 2]);
        $this->ledger()->onFulfilled($order->fresh('items'), 0, $this->admin());
        $r->refresh();
        $this->assertSame(10_000, $r->recognized_minor);

        // Replay the same state: delta 0 → no third revenue posting.
        $this->ledger()->onFulfilled($order->fresh('items'), 0, $this->admin());

        $revJobs = FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::SaleRevenueRecognized->value)
            ->count();
        $this->assertSame(2, $revJobs);
        // Each posting carries only its increment: two balanced 5000 entries sum to 10000.
        $this->assertSame(5_000, (int) $this->entry('order:'.$order->id.':revenue:5000')->total_debit_minor);
        $this->assertSame(5_000, (int) $this->entry('order:'.$order->id.':revenue:10000')->total_debit_minor);
        $this->assertSame(10_000, CustomerReceivable::query()->where('order_id', $order->id)->value('recognized_minor'));
    }

    public function test_delivery_revenue_is_earned_only_when_the_order_fully_ships(): void
    {
        $order = $this->makeOrder(deliveryFee: 900, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 5_000, 'tax' => 0],
            ['qty' => 1, 'fulfilled' => 0, 'line_total' => 5_000, 'tax' => 0],
        ]);

        $this->ledger()->onFulfilled($order, 0, $this->admin());
        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(0, $r->delivery_minor); // not complete yet

        $order->items()->where('line_total_minor', 5_000)->where('fulfilled_qty', 0)->update(['fulfilled_qty' => 1]);
        $this->ledger()->onFulfilled($order->fresh('items'), 0, $this->admin());
        $r->refresh();
        $this->assertSame(900, $r->delivery_minor); // now earned
    }

    public function test_zero_cost_issue_never_fabricates_cogs(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 8_000, 'tax' => 0],
        ]);

        $this->ledger()->onFulfilled($order, issuedCostMinor: 0, actor: $this->admin());

        $this->assertSame(0, FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::CostOfGoodsSoldRecognized->value)->count());
        $this->assertSame(0, CustomerReceivable::query()->where('order_id', $order->id)->value('cogs_minor'));
        // Revenue still recognises.
        $this->assertSame(8_000, CustomerReceivable::query()->where('order_id', $order->id)->value('recognized_minor'));
    }

    // ── §05 / §06 / §07 settlement allocation ──────────────────────────────────

    public function test_received_advance_settles_a_recognised_receivable_without_new_cash(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 12_000, 'tax' => 0],
        ]);

        // Money arrives first: it only credits the advance pool, no allocation yet (§05).
        $this->ledger()->onPaymentReceived($order, 12_000, 'AMD', $this->admin());
        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(12_000, $r->advanced_minor);
        $this->assertSame(0, $r->recognized_minor);
        $this->assertSame(0, $r->allocated_minor);
        $this->assertSame(0, FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::CustomerAdvanceAllocated->value)->count());

        // Revenue recognition then consumes the advance to settle (§06 / §07).
        $this->ledger()->onFulfilled($order, 0, $this->admin());
        $r->refresh();
        $this->assertSame(12_000, $r->allocated_minor);
        $this->assertSame('settled', $r->status->value);

        $alloc = $this->entry('order:'.$order->id.':allocation:12000');
        $this->assertLine($alloc, PostingDirection::Debit, '2120', 12_000); // advance
        $this->assertLine($alloc, PostingDirection::Credit, '1110', 12_000); // AR
    }

    public function test_allocation_cannot_exceed_the_outstanding_obligation(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 7_000, 'tax' => 0],
        ]);

        $this->ledger()->onFulfilled($order, 0, $this->admin());   // AR = 7000
        $this->ledger()->onPaymentReceived($order, 9_000, 'AMD', $this->admin()); // over-receipt

        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();
        $this->assertSame(7_000, $r->allocated_minor);  // capped at outstanding
        $this->assertSame(2_000, $r->availableAdvanceMinor()); // 2000 stays a liability
    }

    // ── §03 / §04 fail-closed on misconfiguration ──────────────────────────────

    public function test_unmapped_receivable_account_parks_the_recognition_and_posts_nothing(): void
    {
        Config::set('lumex.finance.account_map.receivable', '9999');

        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 5_000, 'tax' => 0],
        ]);

        $this->ledger()->onFulfilled($order, 0, $this->admin());

        $this->assertSame(0, FinancialJournalEntry::query()->where('source_event_id', 'like', 'order:%revenue:%')->count());

        $job = FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::SaleRevenueRecognized->value)->sole();
        $this->assertSame(PostingJobStatus::Pending, $job->status); // retried, not lost
        $this->assertStringContainsString('FINANCE_MAPPING_MISSING', (string) $job->last_error);
    }

    public function test_payment_and_fulfilment_never_touch_revenue_at_order_creation(): void
    {
        // Creating an order posts nothing; nothing is recognised until fulfilment.
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 0, 'line_total' => 3_000, 'tax' => 0],
        ]);

        $this->assertSame(0, FinancialPostingJob::query()->count());
        $this->assertSame(0, CustomerReceivable::query()->where('order_id', $order->id)->count());
    }

    // ── §33 admin visibility ───────────────────────────────────────────────────

    public function test_admin_can_list_and_read_receivables(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 9_000, 'tax' => 0],
        ]);
        $this->ledger()->onFulfilled($order, 0, $this->admin());
        $r = CustomerReceivable::query()->where('order_id', $order->id)->sole();

        $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/finance/receivables')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.recognizedMinor', 9_000);

        $this->actingAs($this->admin())
            ->getJson("/api/v1/admin/finance/receivables/{$r->id}")
            ->assertOk()
            ->assertJsonPath('id', (string) $r->id)
            ->assertJsonStructure(['id', 'orderNumber', 'recognizedMinor', 'outstandingMinor', 'cogsMinor', 'status']);
    }

    public function test_receivable_visibility_is_denied_to_non_finance_roles(): void
    {
        $order = $this->makeOrder(deliveryFee: 0, items: [
            ['qty' => 1, 'fulfilled' => 1, 'line_total' => 1_000, 'tax' => 0],
        ]);
        $this->ledger()->onFulfilled($order, 0, $this->admin());

        $this->actingAs($this->makeUser('manager'))->getJson('/api/v1/admin/finance/receivables')->assertForbidden();
        $this->actingAs($this->makeUser('customer'))->getJson('/api/v1/admin/finance/receivables')->assertForbidden();
    }

    // ── helpers ────────────────────────────────────────────────────────────────

    private function ledger(): ReceivableLedger
    {
        return app(ReceivableLedger::class);
    }

    private function entry(string $sourceEventId): FinancialJournalEntry
    {
        $job = FinancialPostingJob::query()->where('source_event_id', $sourceEventId)->sole();
        $this->assertSame(PostingJobStatus::Posted, $job->status, "job {$sourceEventId} not posted: {$job->last_error}");

        return FinancialJournalEntry::query()->with(['lines.account'])->findOrFail($job->journal_entry_id);
    }

    /** @param list<array{qty:int, fulfilled:int, line_total:int, tax:int}> $items */
    private function makeOrder(int $deliveryFee, array $items): Order
    {
        $subtotal = array_sum(array_column($items, 'line_total'));
        $tax = array_sum(array_column($items, 'tax'));

        /** @var Order $order */
        $order = Order::query()->create([
            'order_number' => 'ORD-REV-'.uniqid(),
            'user_id' => $this->customer()->id,
            'status' => OrderStatus::Processing,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => OrderDeliveryStatus::None,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $subtotal,
            'discount_minor' => 0,
            'tax_minor' => $tax,
            'delivery_fee_minor' => $deliveryFee,
            'total_minor' => $subtotal + $tax + $deliveryFee,
            'placed_at' => now(),
        ]);

        foreach ($items as $row) {
            OrderItem::query()->create([
                'order_id' => $order->id,
                'sellable_type' => 'product',
                'sellable_id' => 1,
                'sku' => 'LX-REV-'.uniqid(),
                'name_hy' => 'Rev item',
                'name_ru' => 'Rev item',
                'quantity' => number_format($row['qty'], 3, '.', ''),
                'fulfilled_qty' => number_format($row['fulfilled'], 3, '.', ''),
                'unit_base_minor' => intdiv($row['line_total'], $row['qty']),
                'unit_applied_minor' => intdiv($row['line_total'], $row['qty']),
                'line_discount_minor' => 0,
                'cart_allocation_minor' => 0,
                'tax_alloc_minor' => $row['tax'],
                'line_total_minor' => $row['line_total'],
                'currency' => 'AMD',
            ]);
        }

        return $order->load('items');
    }

    private function assertLine(FinancialJournalEntry $entry, PostingDirection $direction, string $accountCode, int $amountMinor): void
    {
        $match = $entry->lines->first(fn ($l) => $l->direction === $direction && $l->account?->code === $accountCode);

        $this->assertNotNull($match, "Expected {$direction->value} line on account {$accountCode}.");
        $this->assertSame($amountMinor, (int) $match->amount_minor);
    }

    private function admin(): User
    {
        return $this->makeUser('admin');
    }

    private function customer(): User
    {
        // RefreshDatabase rolls back per test, so always make one fresh.
        return $this->makeUser('customer');
    }

    private function makeUser(string $roleName): User
    {
        $user = User::query()->create([
            'name' => ucfirst($roleName).' User',
            'email' => $roleName.'-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        if ($roleName !== 'customer') {
            $user->roles()->attach(Role::query()->where('name', $roleName)->firstOrFail()->id);
        }

        return $user->refresh();
    }
}
