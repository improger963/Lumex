<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\PostingDirection;
use App\Enums\PostingJobStatus;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialPostingJob;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\PaymentMethod;
use App\Models\Role;
use App\Models\User;
use App\Services\Finance\Integration\FinancialPostingCoordinator;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Tests\TestCase;

/**
 * Contract coverage for the Backend V8.2 financial DOMAIN INTEGRATION layer
 * (§02 rules / §03 fail-closed account map / §04 durable posting outbox /
 * §07 revenue recognition separation / §42 visibility).
 *
 * This is NOT the V8.1 core (that stays covered by FinanceContractTest). Here the
 * promises asserted are the integration ones: a confirmed customer payment is
 * captured as a DURABLE intent that resolves through the FinanceEngine into a
 * balanced entry (Dr cash|bank / Cr customer advance) WITHOUT ever recognising
 * revenue; posting is idempotent on the source event; a missing/mis-provisioned
 * account or an uncovered period FAILS CLOSED (the intent is parked, never guessed
 * and never lost); the domain operation never breaks when posting fails; and the
 * outbox is observable to finance admins only.
 */
final class FinanceIntegrationContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    // ── §07 payment receipt posts as unearned, never as revenue ────────────────

    public function test_online_payment_posts_dr_bank_cr_customer_advance(): void
    {
        $job = $this->enqueuePayment('evt-online-1', 250_000, 'bank_transfer');

        // Sync queue resolves the intent immediately after enqueue.
        $job->refresh();
        $this->assertSame(PostingJobStatus::Posted, $job->status);
        $this->assertNotNull($job->journal_entry_id);
        $this->assertNull($job->last_error);

        $entry = FinancialJournalEntry::query()->with(['lines.account'])->findOrFail($job->journal_entry_id);
        $this->assertSame(JournalSourceDomain::Payment, $entry->source_domain);
        $this->assertSame(250_000, (int) $entry->total_debit_minor);
        $this->assertSame(250_000, (int) $entry->total_credit_minor);
        $this->assertTrue($entry->isBalanced());

        // Dr bank(1020), Cr customer advance(2120) — no revenue account touched (§05/§07).
        $this->assertLine($entry, PostingDirection::Debit, '1020', 250_000);
        $this->assertLine($entry, PostingDirection::Credit, '2120', 250_000);
        $this->assertNotContains('4010', array_map(fn ($l) => $l->account?->code, $entry->lines->all()));
    }

    public function test_cash_payment_lands_in_cash_till_not_bank(): void
    {
        $job = $this->enqueuePayment('evt-cash-1', 12_500, 'cash_on_delivery');
        $job->refresh();

        $entry = FinancialJournalEntry::query()->with(['lines.account'])->findOrFail($job->journal_entry_id);
        $this->assertLine($entry, PostingDirection::Debit, '1010', 12_500);
        $this->assertLine($entry, PostingDirection::Credit, '2120', 12_500);
    }

    // ── §10 / §04 idempotency ──────────────────────────────────────────────────

    public function test_enqueue_is_idempotent_on_source_event(): void
    {
        $first = $this->enqueuePayment('evt-dup', 30_000, 'bank_transfer');
        $second = $this->enqueuePayment('evt-dup', 30_000, 'bank_transfer');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, FinancialPostingJob::query()->where('source_event_id', 'evt-dup')->count());
        $this->assertSame(1, FinancialJournalEntry::query()->where('source_event_id', 'evt-dup')->count());
    }

    public function test_reprocessing_a_posted_intent_never_double_posts(): void
    {
        $job = $this->enqueuePayment('evt-replay', 40_000, 'bank_transfer');
        $job->refresh();
        $entryId = $job->journal_entry_id;

        $this->coordinator()->process($job->id); // manual replay after it is already Posted

        $this->assertSame(1, FinancialJournalEntry::query()->count());
        $job->refresh();
        $this->assertSame($entryId, $job->journal_entry_id);
        $this->assertSame(PostingJobStatus::Posted, $job->status);
    }

    // ── §03 fail-closed account mapping ────────────────────────────────────────

    public function test_missing_mapped_account_parks_the_intent_and_posts_nothing(): void
    {
        // Point the customer-advance key at a code that does not exist on the chart.
        Config::set('lumex.finance.account_map.customer_advance', '9999');

        $job = $this->enqueuePayment('evt-unmapped', 15_000, 'bank_transfer');
        $job->refresh();

        $this->assertSame(0, FinancialJournalEntry::query()->count());
        $this->assertSame(PostingJobStatus::Pending, $job->status); // retried, not silently dropped
        $this->assertStringContainsString('FINANCE_MAPPING_MISSING', (string) $job->last_error);
    }

    public function test_unpostable_mapped_account_fails_closed(): void
    {
        // 1000 is a non-postable rollup node — map cash onto it.
        Config::set('lumex.finance.account_map.bank', '1000');

        $job = $this->enqueuePayment('evt-unpostable', 15_000, 'bank_transfer');
        $job->refresh();

        $this->assertSame(0, FinancialJournalEntry::query()->count());
        $this->assertStringContainsString('FINANCE_ACCOUNT_UNPOSTABLE', (string) $job->last_error);
    }

    // ── §34 period enforcement is a recoverable park ───────────────────────────

    public function test_uncovered_period_backs_off_for_retry_then_fails_after_max_attempts(): void
    {
        // A date the open period does not cover (§34).
        $job = $this->enqueuePayment('evt-period', 5000, 'bank_transfer', postedAt: '2035-01-01T00:00:00+00:00');
        $job->refresh();

        $this->assertSame(0, FinancialJournalEntry::query()->count());
        $this->assertSame(PostingJobStatus::Pending, $job->status);
        $this->assertSame(1, $job->attempts);
        $this->assertStringContainsString('PERIOD_NOT_FOUND', (string) $job->last_error);
        $this->assertTrue($job->available_at->greaterThanOrEqualTo(now()), 'backoff should push availability forward');

        // Exhaust the retry budget: the sweep stops parking it and marks it failed for review.
        Config::set('lumex.finance.posting.max_attempts', 1);
        $job->forceFill(['attempts' => 1])->save();
        $this->coordinator()->process($job->id);
        $job->refresh();

        $this->assertSame(PostingJobStatus::Failed, $job->status);
        $this->assertSame(0, FinancialJournalEntry::query()->count());
    }

    // ── §04 resilience net: the sweep resolves a due intent ────────────────────

    public function test_sweep_command_resolves_a_due_pending_intent(): void
    {
        // Record the intent WITHOUT the after-commit fast path (row written directly),
        // proving the scheduled sweep alone guarantees delivery.
        $job = FinancialPostingJob::query()->create([
            'source_domain' => JournalSourceDomain::Payment->value,
            'source_event_id' => 'evt-sweep',
            'posting_type' => FinancialPostingType::PaymentReceived->value,
            'source_record_type' => 'payment_transaction',
            'source_record_id' => '9001',
            'payload' => [
                'amount_minor' => 61_000,
                'currency' => 'AMD',
                'payment_method' => 'bank_transfer',
                'posted_at' => now()->toIso8601String(),
            ],
            'status' => PostingJobStatus::Pending->value,
            'attempts' => 0,
            'available_at' => now()->subMinute(),
            'version' => 1,
        ]);

        $this->assertSame(0, FinancialJournalEntry::query()->count());

        $this->artisan('finance:process-postings')->assertSuccessful();

        $job->refresh();
        $this->assertSame(PostingJobStatus::Posted, $job->status);
        $this->assertNotNull($job->journal_entry_id);
        $this->assertSame(1, FinancialJournalEntry::query()->count());
    }

    // ── end-to-end: a real cash capture flows domain → outbox → ledger ─────────

    public function test_confirming_a_payment_captures_through_the_outbox_end_to_end(): void
    {
        $customer = $this->makeUser('customer');
        $admin = $this->makeUser('admin');
        $this->seedCashPaymentMethod();
        $order = $this->makeOrder($customer, 10_000);

        $intentId = $this->actingAs($customer)
            ->postJson("/api/v1/account/orders/{$order->id}/payments", ['methodCode' => 'cash_on_delivery'])
            ->assertCreated()->json('intent.id');

        $attemptId = $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/intents/{$intentId}/attempts")
            ->assertCreated()->json('attempt.id');

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/payments/attempts/{$attemptId}/confirm-cash", ['amountMinor' => 10_000])
            ->assertOk();

        // The domain committed AND a durable intent resolved to a balanced entry.
        $job = FinancialPostingJob::query()->where('source_domain', JournalSourceDomain::Payment->value)->sole();
        $this->assertSame(PostingJobStatus::Posted, $job->status);
        $this->assertSame(10_000, (int) $job->payload['amount_minor']);

        $entry = FinancialJournalEntry::query()->with(['lines.account'])->findOrFail($job->journal_entry_id);
        $this->assertSame(10_000, (int) $entry->total_debit_minor);
        $this->assertLine($entry, PostingDirection::Debit, '1010', 10_000); // cash on delivery → till
        $this->assertLine($entry, PostingDirection::Credit, '2120', 10_000); // customer advance, not revenue
    }

    // ── §42 visibility, gated to finance admins ────────────────────────────────

    public function test_admin_can_list_and_read_posting_intents(): void
    {
        $admin = $this->makeUser('admin');
        $job = $this->enqueuePayment('evt-visibility', 5_000, 'bank_transfer');

        $list = $this->actingAs($admin)
            ->getJson('/api/v1/admin/finance/posting-jobs')
            ->assertOk()
            ->assertJsonPath('total', 1);

        $this->assertSame('payment_received', $list->json('items.0.postingType'));
        $this->assertSame('posted', $list->json('items.0.status'));

        $this->actingAs($admin)
            ->getJson("/api/v1/admin/finance/posting-jobs/{$job->id}")
            ->assertOk()
            ->assertJsonPath('id', (string) $job->id)
            ->assertJsonStructure(['id', 'uuid', 'sourceEventId', 'payload', 'attempts', 'status']);
    }

    public function test_posting_visibility_is_denied_to_non_finance_roles(): void
    {
        $this->enqueuePayment('evt-deny', 1000, 'bank_transfer');

        $this->actingAs($this->makeUser('manager'))
            ->getJson('/api/v1/admin/finance/posting-jobs')
            ->assertForbidden();

        $this->actingAs($this->makeUser('customer'))
            ->getJson('/api/v1/admin/finance/posting-jobs')
            ->assertForbidden();
    }

    // ── helpers ────────────────────────────────────────────────────────────────

    private function coordinator(): FinancialPostingCoordinator
    {
        return app(FinancialPostingCoordinator::class);
    }

    private function enqueuePayment(
        string $sourceEventId,
        int $amountMinor,
        string $method,
        ?string $postedAt = null,
    ): FinancialPostingJob {
        return $this->coordinator()->enqueue(
            sourceDomain: JournalSourceDomain::Payment,
            postingType: FinancialPostingType::PaymentReceived,
            sourceEventId: $sourceEventId,
            payload: [
                'amount_minor' => $amountMinor,
                'currency' => 'AMD',
                'payment_method' => $method,
                'order_number' => 'ORD-1',
                'posted_at' => $postedAt ?? now()->toIso8601String(),
            ],
            sourceRecordType: 'payment_transaction',
            sourceRecordId: (string) crc32($sourceEventId),
        );
    }

    private function assertLine(FinancialJournalEntry $entry, PostingDirection $direction, string $accountCode, int $amountMinor): void
    {
        $match = $entry->lines->first(fn ($l) => $l->direction === $direction && $l->account?->code === $accountCode);

        $this->assertNotNull($match, "Expected {$direction->value} line on account {$accountCode}.");
        $this->assertSame($amountMinor, (int) $match->amount_minor);
    }

    private function seedCashPaymentMethod(): void
    {
        PaymentMethod::query()->updateOrCreate(
            ['code' => 'cash_on_delivery'],
            [
                'kind' => 'offline',
                'provider' => 'cash',
                'name_hy' => ['hy' => 'Cash on delivery'],
                'name_ru' => ['ru' => 'Cash on delivery'],
                'is_active' => true,
                'display_order' => 1,
            ],
        );
    }

    private function makeOrder(User $customer, int $totalMinor): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-INT-'.uniqid(),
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
            'sku' => 'LX-INT-'.uniqid(),
            'name_hy' => 'Test product',
            'name_ru' => 'Test product',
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
