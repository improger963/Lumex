<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\PostingDirection;
use App\Enums\PostingJobStatus;
use App\Models\ChartOfAccount;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialPostingJob;
use App\Models\FinancialTransfer;
use App\Models\Role;
use App\Models\User;
use App\Services\Finance\Integration\TreasuryLedger;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Contract coverage for Backend V8.3 §2 — treasury essentials.
 *
 * Exercises the TreasuryLedger write path (income/expense movements and internal
 * transfers) end-to-end through the posting outbox, asserting the double-entry
 * shape, idempotency and the void-reversal rule. HTTP coverage pins the admin
 * `finance` gate.
 */
final class TreasuryContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    private function financeUser(): User
    {
        // Reuse the seeded `admin` role (has all permissions including `finance`).
        $user = User::query()->create([
            'name' => 'Treasurer',
            'email' => 'treasurer+'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $user->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $user->refresh();
    }

    private function category(string $kind, string $code, string $accountCode): FinancialCategory
    {
        $ledger = ChartOfAccount::where('code', $accountCode)->firstOrFail();

        return FinancialCategory::create([
            'code' => $code,
            'kind' => $kind,
            'name_en' => ucfirst($kind).' '.$code,
            'ledger_account_id' => $ledger->id,
            'is_active' => true,
        ]);
    }

    private function settlement(string $kind, string $code, string $accountCode): FinancialAccount
    {
        $ledger = ChartOfAccount::where('code', $accountCode)->firstOrFail();

        return FinancialAccount::create([
            'code' => $code,
            'name_en' => ['en' => $code],
            'name_hy' => ['hy' => $code],
            'name_ru' => ['ru' => $code],
            'kind' => $kind,
            'currency' => 'AMD',
            'ledger_account_id' => $ledger->id,
            'is_active' => true,
        ]);
    }

    private function entry(string $sourceEventId): FinancialJournalEntry
    {
        $job = FinancialPostingJob::where('source_event_id', $sourceEventId)->firstOrFail();
        if ($job->status !== PostingJobStatus::Posted) {
            $statusVal = $job->status instanceof PostingJobStatus ? $job->status->value : (string) $job->status;
            $this->fail("Posting job not settled: status={$statusVal} last_error=".json_encode($job->last_error));
        }

        return FinancialJournalEntry::with('lines.account')->findOrFail($job->journal_entry_id);
    }

    private function assertLine(FinancialJournalEntry $entry, PostingDirection $direction, string $accountCode, int $amount): void
    {
        $line = $entry->lines->first(fn ($l) => $l->direction === $direction && $l->account?->code === $accountCode);
        $this->assertNotNull($line, "Expected {$direction->value} line on account {$accountCode}.");
        $this->assertSame($amount, (int) $line->amount_minor, "{$direction->value} {$accountCode} amount mismatch.");
    }

    // ── §2 income / expense ─────────────────────────────────────────────────────

    public function test_income_movement_posts_debit_bank_credit_category_ledger(): void
    {
        $bank = $this->settlement('bank', 'BANK-MAIN', '1020');
        $cat = $this->category('income', 'MISC_INCOME', '7000');

        $ledger = app(TreasuryLedger::class);
        $mov = $ledger->recordMovement($bank, $cat, 'income', 12000, '2026-12-17');

        $this->assertSame('recorded', $mov->status);
        $entry = $this->entry("mov:{$mov->id}:income");
        $this->assertLine($entry, PostingDirection::Debit, '1020', 12000);
        $this->assertLine($entry, PostingDirection::Credit, '7000', 12000);
    }

    public function test_expense_movement_posts_debit_category_credit_cash(): void
    {
        $cash = $this->settlement('cash', 'TILL-1', '1010');
        $cat = $this->category('expense', 'RENT', '6010');

        $ledger = app(TreasuryLedger::class);
        $mov = $ledger->recordMovement($cash, $cat, 'expense', 450000, '2026-12-17');

        $entry = $this->entry("mov:{$mov->id}:expense");
        $this->assertLine($entry, PostingDirection::Debit, '6010', 450000);
        $this->assertLine($entry, PostingDirection::Credit, '1010', 450000);
    }

    public function test_idempotency_key_replays_without_double_posting(): void
    {
        $bank = $this->settlement('bank', 'BANK-REPLAY', '1020');
        $cat = $this->category('income', 'REPLAY_IN', '7000');
        $ledger = app(TreasuryLedger::class);

        $first = $ledger->recordMovement($bank, $cat, 'income', 5000, '2026-12-17', null, [
            'idempotency_key' => 'fixed-key-1',
        ]);
        $second = $ledger->recordMovement($bank, $cat, 'income', 5000, '2026-12-17', null, [
            'idempotency_key' => 'fixed-key-1',
        ]);

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, FinancialPostingJob::where('source_event_id', "mov:{$first->id}:income")->count());
    }

    public function test_voiding_books_a_compensating_entry_never_deletes_the_original(): void
    {
        $bank = $this->settlement('bank', 'BANK-VOID', '1020');
        $cat = $this->category('expense', 'SUPPLIES', '6010');
        $ledger = app(TreasuryLedger::class);
        $actor = $this->financeUser();

        $mov = $ledger->recordMovement($bank, $cat, 'expense', 8000, '2026-12-17', $actor);
        $voided = $ledger->voidMovement($mov, $actor, 'duplicate booking');

        $this->assertSame('voided', $voided->status);
        $this->assertDatabaseHas('financial_movements', ['id' => $mov->id]);

        // Original expense entry still exists; compensating income reverses it.
        $this->entry("mov:{$mov->id}:expense");
        $reverse = $this->entry("mov:{$mov->id}:void");
        $this->assertLine($reverse, PostingDirection::Debit, '1020', 8000);
        $this->assertLine($reverse, PostingDirection::Credit, '6010', 8000);
    }

    // ── §2 internal transfer ────────────────────────────────────────────────────

    public function test_internal_transfer_posts_debit_destination_credit_source(): void
    {
        $cash = $this->settlement('cash', 'TILL-XFER', '1010');
        $bank = $this->settlement('bank', 'BANK-XFER', '1020');
        $ledger = app(TreasuryLedger::class);
        $actor = $this->financeUser();

        $transfer = FinancialTransfer::create([
            'transfer_number' => 'TRF-TEST-1',
            'from_account_id' => $cash->id,
            'to_account_id' => $bank->id,
            'amount_minor' => 100000,
            'currency' => 'AMD',
            'occurred_at' => '2026-12-17',
            'status' => 'pending',
            'created_by' => $actor->id,
        ]);

        $posted = $ledger->postTransfer($transfer, $actor);
        $this->assertSame('posted', $posted->status);

        $entry = $this->entry("xfer:{$transfer->id}:posted");
        $this->assertLine($entry, PostingDirection::Debit, '1020', 100000);
        $this->assertLine($entry, PostingDirection::Credit, '1010', 100000);
    }

    public function test_pending_transfer_never_posts_until_confirmed(): void
    {
        $cash = $this->settlement('cash', 'TILL-DRAFT', '1010');
        $bank = $this->settlement('bank', 'BANK-DRAFT', '1020');

        $transfer = FinancialTransfer::create([
            'transfer_number' => 'TRF-DRAFT-1',
            'from_account_id' => $cash->id,
            'to_account_id' => $bank->id,
            'amount_minor' => 50000,
            'currency' => 'AMD',
            'occurred_at' => '2026-12-17',
            'status' => 'pending',
        ]);

        $this->assertSame(0, FinancialPostingJob::where('source_event_id', "xfer:{$transfer->id}:posted")->count());
    }

    // ── §2 HTTP surface + RBAC ──────────────────────────────────────────────────

    public function test_admin_can_record_income_over_http(): void
    {
        $actor = $this->financeUser();
        $bank = $this->settlement('bank', 'BANK-HTTP', '1020');
        $cat = $this->category('income', 'SERVICE_FEE', '7000');

        $res = $this->actingAs($actor)->postJson('/api/v1/admin/finance/treasury/movements', [
            'direction' => 'income',
            'category_id' => $cat->id,
            'financial_account_id' => $bank->id,
            'amount_minor' => 15000,
            'occurred_at' => '2026-12-17',
        ]);

        $res->assertCreated()->assertJsonPath('data.direction', 'income');
        $this->assertDatabaseHas('financial_movements', ['id' => $res->json('data.id'), 'amount_minor' => 15000]);
    }

    public function test_treasury_surface_denies_non_finance_roles(): void
    {
        $plain = User::query()->create([
            'name' => 'Plain',
            'email' => 'plain+'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $plain->roles()->attach(Role::query()->where('name', 'customer')->firstOrFail()->id);

        $this->actingAs($plain)->getJson('/api/v1/admin/finance/treasury/movements')->assertForbidden();
        $this->actingAs($plain)->postJson('/api/v1/admin/finance/treasury/movements', [])->assertForbidden();
    }
}
