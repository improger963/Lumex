<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Phase 03 §6/§7 — retire the ACTIVE accounting surface's data footprints.
 *
 * Scope is deliberately tiny and non-destructive to financial history:
 *
 *  - the `finance` permission row + its role grants (the Permission enum case
 *    is gone, so the grant could never be satisfied again);
 *  - the `finance_posting_failed` Telegram template row (its event type left
 *    the enum — the renderer would blank the message anyway);
 *  - the stale `finance` key inside the persisted per-category Telegram maps
 *    (installation settings + staff bindings), so the settings screen stops
 *    carrying a category nothing emits to.
 *
 * Every archive table (chart_of_accounts, financial_*, supplier_*,
 * purchase_orders, goods_receipts, payments, refunds, orders) is untouched —
 * historical money records stay as protected read-only archive. The full
 * pre-phase snapshot lives in backups/lumex-pre-phase03-20261222-111430.sql,
 * which is why down() is forward-only by design.
 */
return new class extends Migration
{
    public function up(): void
    {
        $financeIds = DB::table('permissions')->where('name', 'finance')->pluck('id')->all();

        if ($financeIds !== []) {
            DB::table('role_permission')->whereIn('permission_id', $financeIds)->delete();
            DB::table('permissions')->whereIn('id', $financeIds)->delete();
        }

        DB::table('telegram_templates')->where('key', 'finance_posting_failed')->delete();

        foreach (DB::table('telegram_settings')->whereNotNull('categories')->get(['id', 'categories']) as $row) {
            $categories = json_decode((string) $row->categories, true);
            if (is_array($categories) && array_key_exists('finance', $categories)) {
                unset($categories['finance']);
                DB::table('telegram_settings')->where('id', $row->id)
                    ->update(['categories' => json_encode($categories, JSON_THROW_ON_ERROR)]);
            }
        }

        foreach (DB::table('telegram_bindings')->whereNotNull('categories')->get(['id', 'categories']) as $row) {
            $categories = json_decode((string) $row->categories, true);
            if (is_array($categories) && array_key_exists('finance', $categories)) {
                unset($categories['finance']);
                DB::table('telegram_bindings')->where('id', $row->id)
                    ->update(['categories' => json_encode($categories, JSON_THROW_ON_ERROR)]);
            }
        }
    }

    public function down(): void
    {
        // Forward-only. Restoring the grant would resurrect an access key for
        // routes and enum cases that no longer exist; the pre-phase backup
        // above is the recovery path.
    }
};
