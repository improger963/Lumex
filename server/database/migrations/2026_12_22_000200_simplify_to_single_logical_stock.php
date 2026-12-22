<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Phase 02 — replace warehouse-dependent stock ownership with a single
 * logical stock balance per sellable product/variant.
 *
 * Data-only, versioned, non-destructive transition (no schema changes):
 *
 *  1. Ensures the one logical stock location (warehouses.code = the configured
 *     `lumex.inventory.logical_warehouse_code`). Every historical warehouse row
 *     stays untouched as immutable archive; none of them is manageable anymore.
 *  2. Consolidates the SELLABLE truth — the balances sitting in ACTIVE
 *     warehouses — into the single logical balance per sellable, preserving the
 *     exact on-hand/reserved/incoming totals and reservation ownership. Source
 *     rows are zeroed, never deleted, so the ledger trail stays intact.
 *  3. Leaves inactive/stranded/audit-fixture balances completely untouched:
 *     they were never sellable (AvailabilityService counted active warehouses
 *     only) and they are NOT merged into sellable quantities. They remain as
 *     archive rows and are reported for operator review.
 *  4. Re-points still-active reservations and reserved order allocations at the
 *     logical balance so the reservation lifecycle keeps owning the same units.
 *  5. Retires the obsolete `suppliers` / `purchases` / `purchases.manage`
 *     permission rows and the supplier-payment-due Telegram template/settings
 *     entries (notification workflow retired with procurement).
 *
 * Forward-only: down() intentionally does nothing — the recoverable backup is
 * the restore path (server/.run/phase02-backup.php).
 */
return new class extends Migration
{
    public function up(): void
    {
        $code = (string) config('lumex.inventory.logical_warehouse_code', 'LUMEX-STOCK');

        // 1 — the single logical stock location.
        $logicalId = DB::table('warehouses')->where('code', $code)->value('id');
        if ($logicalId === null) {
            $now = now();
            $logicalId = (int) DB::table('warehouses')->insertGetId([
                'code' => $code,
                'name' => 'Lumex Stock',
                'is_active' => 1,
                'is_default' => 1,
                'notes' => 'Single logical stock location created by the Phase 02 simplification. Warehouse management is retired; historical warehouse rows are archive data.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        } else {
            DB::table('warehouses')->where('id', $logicalId)->update(['is_active' => 1, 'is_default' => 1]);
        }
        $logicalId = (int) $logicalId;

        // 2 — consolidate active-warehouse balances per sellable into the logical row.
        $activeIds = DB::table('warehouses')
            ->where('is_active', 1)
            ->where('id', '!=', $logicalId)
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $balances = DB::table('inventory_balances')
            ->where(fn ($q) => $q
                ->where('warehouse_id', $logicalId)
                ->when($activeIds !== [], fn ($w) => $w->orWhereIn('warehouse_id', $activeIds)))
            ->orderBy('id')
            ->get();

        $groups = $balances->groupBy(fn (object $b): string => $b->sellable_type.':'.$b->sellable_id);
        foreach ($groups as $group) {
            /** @var list<object> $rows */
            $rows = $group->values()->all();
            $ids = array_map(static fn (object $r): int => (int) $r->id, $rows);

            $agg = DB::table('inventory_balances')
                ->whereIn('id', $ids)
                ->selectRaw('COALESCE(SUM(on_hand_qty), 0) AS on_hand, COALESCE(SUM(reserved_qty), 0) AS reserved, COALESCE(SUM(incoming_qty), 0) AS incoming')
                ->first();

            $first = $rows[0];
            $logicalRow = null;
            foreach ($rows as $row) {
                if ((int) $row->warehouse_id === $logicalId) {
                    $logicalRow = $row;
                    break;
                }
            }

            if ($logicalRow === null) {
                DB::table('inventory_balances')->insert([
                    'sellable_type' => $first->sellable_type,
                    'sellable_id' => $first->sellable_id,
                    'product_id' => $first->product_id,
                    'variant_id' => $first->variant_id,
                    'warehouse_id' => $logicalId,
                    'on_hand_qty' => $agg->on_hand,
                    'reserved_qty' => $agg->reserved,
                    'incoming_qty' => $agg->incoming,
                    'version' => 1,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            } else {
                DB::table('inventory_balances')
                    ->where('id', $logicalRow->id)
                    ->update([
                        'on_hand_qty' => $agg->on_hand,
                        'reserved_qty' => $agg->reserved,
                        'incoming_qty' => $agg->incoming,
                        'version' => DB::raw('version + 1'),
                        'updated_at' => now(),
                    ]);
            }

            // Zero the retired source rows (kept as archive, never deleted).
            foreach ($rows as $row) {
                if ((int) $row->warehouse_id === $logicalId) {
                    continue;
                }
                DB::table('inventory_balances')
                    ->where('id', $row->id)
                    ->update([
                        'on_hand_qty' => 0,
                        'reserved_qty' => 0,
                        'incoming_qty' => 0,
                        'version' => DB::raw('version + 1'),
                        'updated_at' => now(),
                    ]);
            }
        }

        // 3 — reservation ownership follows the consolidated balances. Historical
        // (consumed/released/expired) rows keep their original warehouse stamp.
        DB::table('inventory_reservations')
            ->where('status', 'active')
            ->where('warehouse_id', '!=', $logicalId)
            ->update(['warehouse_id' => $logicalId, 'updated_at' => now()]);

        DB::table('order_inventory_allocations')
            ->where('status', 'reserved')
            ->where('warehouse_id', '!=', $logicalId)
            ->update(['warehouse_id' => $logicalId, 'updated_at' => now()]);

        // 4 — obsolete procurement permissions and supplier-due notifications.
        $retiredIds = DB::table('permissions')
            ->whereIn('name', ['suppliers', 'purchases', 'purchases.manage'])
            ->pluck('id');
        if ($retiredIds->isNotEmpty()) {
            DB::table('role_permission')->whereIn('permission_id', $retiredIds->all())->delete();
            DB::table('permissions')->whereIn('id', $retiredIds->all())->delete();
        }

        DB::table('telegram_templates')->where('key', 'supplier_payment_due')->delete();
        foreach (DB::table('telegram_settings')->get() as $settings) {
            $categories = json_decode((string) $settings->categories, true);
            if (is_array($categories) && array_key_exists('procurement', $categories)) {
                unset($categories['procurement']);
                DB::table('telegram_settings')
                    ->where('id', $settings->id)
                    ->update(['categories' => json_encode($categories, JSON_UNESCAPED_SLASHES)]);
            }
        }
    }

    /**
     * Forward-only data transition. Rolling back would require re-splitting the
     * consolidated logical balances into their historical per-warehouse rows —
     * information the archive does not carry. Restore from the pre-transition
     * backup instead (see server/.run/phase02-backup.php).
     */
    public function down(): void
    {
        // Intentionally empty.
    }
};
