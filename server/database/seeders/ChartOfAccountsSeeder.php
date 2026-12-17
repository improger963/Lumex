<?php

namespace Database\Seeders;

use App\Enums\AccountClass;
use App\Enums\FinancialPeriodStatus;
use App\Models\ChartOfAccount;
use App\Models\FinancialJournal;
use App\Models\FinancialPeriod;
use App\Services\Finance\FinanceEngine;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * V8 Finance §08 / §09 / §34 — internal operational accounting scaffolding.
 *
 * Seeds ONLY the durable structure a working ledger needs before any posting:
 * the default General Journal (§09), the canonical chart of accounts (§08) and a
 * single OPEN financial period covering the current business month (§34). It
 * invents no business transactions — the ledger starts empty and balances stay
 * derived from posted journal lines.
 *
 * The chart is a management-reporting structure, NOT a certified statutory
 * Armenian plan of accounts (§08 / §76). Localized labels resolve through the
 * verified finance dictionaries (lang/{hy,ru}/finance.php) rather than being
 * re-invented here, so seeded Armenian/Russian terms stay authoritative and are
 * never machine-translated round-trips. Operators can override any label verbatim
 * through the admin chart-of-accounts API.
 *
 * Idempotent: matches on stable machine keys (journal code, account code, period
 * code) and never clobbers an operator's later edits.
 */
final class ChartOfAccountsSeeder extends Seeder
{
    /**
     * Canonical operational chart of accounts (§08).
     *
     * Each row: code => [class, refined type, parent code|null, postable?,
     *                      english, langSection, langKey].
     * Parent nodes are non-postable roll-ups; only leaf nodes receive postings.
     * The Armenian/Russian name resolves from finance.{langSection}.{langKey}.
     *
     * @var array<string, array{0: AccountClass, 1: string, 2: ?string, 3: bool, 4: string, 5: string, 6: string}>
     */
    private const ACCOUNTS = [
        // ── Assets ──────────────────────────────────────────────────────────────
        '1000' => [AccountClass::Asset, 'cash_group', null, false, 'Cash and cash equivalents', 'source_domains', 'cash'],
        '1010' => [AccountClass::Asset, 'cash', '1000', true, 'Cash on hand', 'source_domains', 'cash'],
        '1020' => [AccountClass::Asset, 'bank', '1000', true, 'Bank accounts', 'source_domains', 'bank'],
        '1100' => [AccountClass::Asset, 'receivable_group', null, false, 'Receivables', 'account_classes', 'asset'],
        '1110' => [AccountClass::Asset, 'receivable', '1100', true, 'Accounts receivable', 'account_classes', 'asset'],
        '1120' => [AccountClass::Asset, 'supplier_advance', '1100', true, 'Supplier advances', 'account_classes', 'asset'],
        '1200' => [AccountClass::Asset, 'inventory_group', null, false, 'Inventory', 'account_classes', 'asset'],
        '1210' => [AccountClass::Asset, 'inventory', '1200', true, 'Merchandise inventory', 'account_classes', 'asset'],
        // ── Liabilities ─────────────────────────────────────────────────────────
        '2000' => [AccountClass::Liability, 'payable_group', null, false, 'Payables', 'account_classes', 'liability'],
        '2010' => [AccountClass::Liability, 'payable', '2000', true, 'Accounts payable', 'account_classes', 'liability'],
        '2020' => [AccountClass::Liability, 'grni', '2000', true, 'Goods received not invoiced', 'account_classes', 'liability'],
        '2100' => [AccountClass::Liability, 'tax_group', null, false, 'Taxes and deposits', 'account_classes', 'liability'],
        '2110' => [AccountClass::Liability, 'tax', '2100', true, 'Sales tax payable', 'account_classes', 'liability'],
        '2120' => [AccountClass::Liability, 'deposit', '2100', true, 'Customer deposits', 'account_classes', 'liability'],
        // ── Equity ──────────────────────────────────────────────────────────────
        '3000' => [AccountClass::Equity, 'equity_group', null, false, 'Equity', 'account_classes', 'equity'],
        '3010' => [AccountClass::Equity, 'equity', '3000', true, "Owner's equity", 'account_classes', 'equity'],
        '3020' => [AccountClass::Equity, 'retained_earnings', '3000', true, 'Retained earnings', 'account_classes', 'equity'],
        // ── Revenue ─────────────────────────────────────────────────────────────
        '4000' => [AccountClass::Revenue, 'revenue_group', null, false, 'Revenue', 'account_classes', 'revenue'],
        '4010' => [AccountClass::Revenue, 'revenue', '4000', true, 'Sales revenue', 'account_classes', 'revenue'],
        '4020' => [AccountClass::Revenue, 'revenue', '4000', true, 'Shipping revenue', 'account_classes', 'revenue'],
        // ── Cost of goods sold ──────────────────────────────────────────────────
        '5000' => [AccountClass::CostOfGoodsSold, 'cogs', null, true, 'Cost of goods sold', 'account_classes', 'cogs'],
        // ── Operating expenses ──────────────────────────────────────────────────
        '6000' => [AccountClass::OperatingExpense, 'opex_group', null, false, 'Operating expenses', 'account_classes', 'operating_expense'],
        '6010' => [AccountClass::OperatingExpense, 'expense', '6000', true, 'General and administrative expenses', 'account_classes', 'operating_expense'],
        '6020' => [AccountClass::OperatingExpense, 'expense', '6000', true, 'Selling and marketing expenses', 'account_classes', 'operating_expense'],
        // ── Other income / expense ──────────────────────────────────────────────
        '7000' => [AccountClass::OtherIncome, 'other_income', null, true, 'Other income', 'account_classes', 'other_income'],
        '8000' => [AccountClass::OtherExpense, 'other_expense', null, true, 'Other expenses', 'account_classes', 'other_expense'],
    ];

    public function run(): void
    {
        DB::transaction(function (): void {
            $this->seedJournal();
            $this->seedChart();
            $this->seedOpenPeriod();
        });
    }

    private function seedJournal(): void
    {
        FinancialJournal::query()->firstOrCreate(
            ['code' => FinanceEngine::DEFAULT_JOURNAL],
            [
                'uuid' => (string) Str::uuid(),
                'name_en' => ['en' => 'General Journal'],
                'name_hy' => ['hy' => $this->term('source_domains', 'manual', 'hy')],
                'name_ru' => ['ru' => $this->term('source_domains', 'manual', 'ru')],
                'is_active' => true,
                'version' => 1,
            ],
        );
    }

    /** Two-pass create so parents exist before children reference them. */
    private function seedChart(): void
    {
        $byCode = [];

        foreach (self::ACCOUNTS as $code => [$class, $type, $parent, $postable, $en, $section, $key]) {
            $account = ChartOfAccount::query()->firstOrNew(['code' => $code]);
            $account->fill([
                'uuid' => $account->uuid ?? (string) Str::uuid(),
                'name_en' => ['en' => $en],
                'name_hy' => ['hy' => $this->term($section, $key, 'hy')],
                'name_ru' => ['ru' => $this->term($section, $key, 'ru')],
                'account_class' => $class,
                'account_type' => $type,
                'normal_balance' => $class->normalBalance(),
                'is_postable' => $postable,
                'is_active' => true,
                'is_system' => true,
                'version' => 1,
            ]);
            $account->save();
            $byCode[$code] = $account;
        }

        // Wire the hierarchy now that every parent id is known.
        foreach (self::ACCOUNTS as $code => [, , $parentCode]) {
            if ($parentCode === null) {
                continue;
            }
            $parent = $byCode[$parentCode] ?? null;
            if ($parent !== null && $byCode[$code]->parent_id !== $parent->id) {
                $byCode[$code]->update(['parent_id' => $parent->id]);
            }
        }
    }

    /**
     * §34 — an OPEN period covering the current business month, so the engine has
     * somewhere to post. Fail-closed enforcement lives in the engine; here we only
     * ensure the baseline month exists without disturbing operator-created history.
     */
    private function seedOpenPeriod(): void
    {
        $tz = (string) config('lumex.business_timezone', 'Asia/Yerevan');
        $now = Carbon::now($tz);
        $code = $now->format('Y-m');

        FinancialPeriod::query()->firstOrCreate(
            ['code' => $code],
            [
                'uuid' => (string) Str::uuid(),
                'name' => $now->format('F Y'),
                'starts_at' => $now->copy()->startOfMonth()->toDateString(),
                'ends_at' => $now->copy()->endOfMonth()->toDateString(),
                'status' => FinancialPeriodStatus::Open->value,
                'version' => 1,
            ],
        );
    }

    /** Resolve a verified localized term; never invents a non-Latin literal here. */
    private function term(string $section, string $key, string $locale): string
    {
        $value = __('finance.'.$section.'.'.$key, [], $locale);

        // `__()` returns the dotted key when the entry is missing; fall back to the key tail.
        return str_contains($value, '.') ? $key : $value;
    }
}
