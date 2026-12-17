<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Exceptions\ApiException;
use App\Models\ChartOfAccount;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialPeriod;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Contract coverage for the Backend V8 finance core (§08 / §09 / §10 / §32 / §34 /
 * §61). It drives the real HTTP stack so the enforced promises are asserted exactly
 * as an operator sees them: only balanced double-entry posts, replays never
 * double-post, closed/missing periods are refused, posted history is immutable and
 * only correctable by reversal, non-postable accounts are rejected, and every verb
 * is gated behind the admin-only `finance` capability.
 */
final class FinanceContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    // ── §09 balanced double-entry ────────────────────────────────────────────

    public function test_balanced_manual_entry_posts_and_records_derived_totals(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];

        $resp = $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'description' => 'Cash sale',
            'currency' => 'AMD',
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 150_000],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 150_000],
            ],
        ])->assertCreated()
            ->assertJsonPath('replayed', false)
            ->assertJsonPath('isBalanced', true)
            ->assertJsonPath('status', 'posted')
            ->assertJsonPath('totalDebitMinor', 150000)
            ->assertJsonPath('totalCreditMinor', 150000);

        $this->assertNotNull($resp->json('entryNumber'));
        $this->assertSame(2, count($resp->json('lines')));
    }

    public function test_unbalanced_entry_is_rejected_without_writing(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];

        $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 100],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 99],
            ],
        ])->assertStatus(409)->assertJsonPath('code', 'JOURNAL_UNBALANCED');

        $this->assertSame(0, FinancialJournalEntry::query()->count());
    }

    public function test_non_postable_rollup_account_is_refused(): void
    {
        $admin = $this->makeAdmin();
        // 1000 is a non-postable parent node.
        $parent = $this->accountId('1000');
        $child = $this->accountId('4010');

        $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'lines' => [
                ['accountId' => $parent, 'direction' => 'debit', 'amountMinor' => 500],
                ['accountId' => $child, 'direction' => 'credit', 'amountMinor' => 500],
            ],
        ])->assertStatus(422)->assertJsonPath('code', 'ACCOUNT_NOT_POSTABLE');
    }

    // ── §10 durable idempotency ──────────────────────────────────────────────

    public function test_replayed_source_event_never_double_posts(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];
        $payload = [
            'idempotencyKey' => 'sale-0001',
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 80_000],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 80_000],
            ],
        ];

        $first = $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', $payload)
            ->assertCreated()->assertJsonPath('replayed', false)->json('id');

        $second = $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', $payload)
            ->assertOk()->assertJsonPath('replayed', true)->json('id');

        $this->assertSame($first, $second);
        $this->assertSame(1, FinancialJournalEntry::query()->count());
    }

    // ── §34 period enforcement ───────────────────────────────────────────────

    public function test_closed_period_rejects_posting(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];

        $period = FinancialPeriod::query()->firstOrFail();
        $this->actingAs($admin)->postJson("/api/v1/admin/finance/periods/{$period->id}/close", [
            'reason' => 'month end',
        ])->assertOk()->assertJsonPath('status', 'closed');

        $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 1000],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 1000],
            ],
        ])->assertStatus(409)->assertJsonPath('code', 'PERIOD_CLOSED');
    }

    public function test_missing_period_fails_closed(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];

        // A business date with no covering period must be refused, never bucketed.
        $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'postedAt' => '2035-07-01',
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 1000],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 1000],
            ],
        ])->assertStatus(409)->assertJsonPath('code', 'PERIOD_NOT_FOUND');
    }

    public function test_overlapping_period_cannot_be_created(): void
    {
        $admin = $this->makeAdmin();
        $existing = FinancialPeriod::query()->firstOrFail();

        $this->actingAs($admin)->postJson('/api/v1/admin/finance/periods', [
            'code' => 'OVERLAP',
            'name' => 'Overlap attempt',
            'startsAt' => $existing->ends_at->format('Y-m-d'),
            'endsAt' => $existing->ends_at->copy()->addDays(10)->format('Y-m-d'),
        ])->assertStatus(409)->assertJsonPath('code', 'PERIOD_OVERLAP');
    }

    // ── §09 / §32 immutability + reversal ────────────────────────────────────

    public function test_posted_entry_is_immutable_and_reversed_by_compensating_entry(): void
    {
        $admin = $this->makeAdmin();
        [$cash, $revenue] = [$this->accountId('1010'), $this->accountId('4010')];

        $id = $this->actingAs($admin)->postJson('/api/v1/admin/finance/journal', [
            'idempotencyKey' => 'rev-0001',
            'lines' => [
                ['accountId' => $cash, 'direction' => 'debit', 'amountMinor' => 60_000],
                ['accountId' => $revenue, 'direction' => 'credit', 'amountMinor' => 60_000],
            ],
        ])->assertCreated()->json('id');

        $entry = FinancialJournalEntry::query()->with('lines')->findOrFail((int) $id);

        // Direct rewrite of a posted entry is blocked at the ORM guard.
        $blocked = false;
        try {
            $entry->update(['total_debit_minor' => 1]);
        } catch (ApiException $e) {
            $blocked = $e->errorCode === 'FINANCE_IMMUTABLE';
        }
        $this->assertTrue($blocked, 'posted entries must reject field rewrites');

        // Deletion is blocked too.
        $deleteBlocked = false;
        try {
            $entry->delete();
        } catch (ApiException $e) {
            $deleteBlocked = $e->errorCode === 'FINANCE_IMMUTABLE';
        }
        $this->assertTrue($deleteBlocked, 'journal entries are append-only');

        // Reversal posts a NEW mirrored entry and flags the original.
        $reversal = $this->actingAs($admin)->postJson("/api/v1/admin/finance/journal/{$id}/reverse", [
            'reason' => 'data entry error',
        ])->assertOk()
            ->assertJsonPath('status', 'posted')
            ->assertJsonPath('totalDebitMinor', 60000);

        $this->assertNotSame((string) $id, (string) $reversal->json('id'));
        $this->assertSame('reversed', $entry->fresh()->status->value);

        // The reversal mirrors direction: original cash debit → reversal cash credit.
        $reversalLines = collect($reversal->json('lines'))->keyBy('accountCode');
        $this->assertSame('credit', $reversalLines->get('1010')['direction']);
        $this->assertSame('debit', $reversalLines->get('4010')['direction']);
    }

    // ── §61 RBAC gating ──────────────────────────────────────────────────────

    public function test_finance_endpoints_are_denied_without_the_finance_capability(): void
    {
        $manager = $this->makeUser('mgr-'.uniqid().'@example.com', 'manager');
        $customer = $this->makeUser('cust-'.uniqid().'@example.com', 'customer');

        $this->assertFalse($manager->canPermission('finance'), 'manager must not hold finance');

        $this->actingAs($manager)->getJson('/api/v1/admin/finance/accounts')->assertForbidden();
        $this->actingAs($manager)->getJson('/api/v1/admin/finance/journal')->assertForbidden();
        $this->actingAs($customer)->getJson('/api/v1/admin/finance/periods')->assertForbidden();
    }

    public function test_system_chart_account_cannot_be_deleted(): void
    {
        $admin = $this->makeAdmin();
        $systemId = $this->accountId('1010');
        $this->assertTrue(ChartOfAccount::query()->findOrFail($systemId)->is_system);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/finance/accounts/{$systemId}")
            ->assertForbidden();
    }

    // ── §61 chart-of-accounts CRUD ───────────────────────────────────────────

    public function test_operator_can_create_and_relabel_a_custom_account(): void
    {
        $admin = $this->makeAdmin();

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/finance/accounts', [
            'code' => '6100',
            'nameEn' => 'Software subscriptions',
            'accountClass' => 'operating_expense',
            'parentId' => $this->accountId('6000'),
        ])->assertCreated()
            ->assertJsonPath('code', '6100')
            ->assertJsonPath('normalBalance', 'debit')
            ->assertJsonPath('isSystem', false);

        $id = $created->json('id');

        $this->actingAs($admin)->patchJson("/api/v1/admin/finance/accounts/{$id}", [
            'nameEn' => 'SaaS subscriptions',
            'nameHy' => 'SaaS subscriptions',
            'isPostable' => true,
        ])->assertOk()
            ->assertJsonPath('name', 'SaaS subscriptions')
            ->assertJsonPath('version', 2);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private function accountId(string $code): int
    {
        return ChartOfAccount::query()->where('code', $code)->value('id');
    }

    private function makeAdmin(): User
    {
        return $this->makeUser('admin-'.uniqid().'@example.com', 'admin');
    }

    private function makeUser(string $email, string $roleName): User
    {
        $user = User::query()->create([
            'name' => ucfirst($roleName).' User',
            'email' => $email,
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $user->roles()->attach(Role::query()->where('name', $roleName)->firstOrFail()->id);

        return $user->refresh();
    }
}
