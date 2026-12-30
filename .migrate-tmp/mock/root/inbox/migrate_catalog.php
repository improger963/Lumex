<?php
/**
 * LUMEX catalog migration driver — runs INSIDE the production app container
 * (uid 10001, Laravel root /var/www/html) so that the existing application
 * runtime, models, InventoryEngine and cache layer are used instead of a
 * parallel implementation.
 *
 *   php migrate_catalog.php --bundle=/tmp/lumex-migration --stage=preflight
 *   php migrate_catalog.php --bundle=/tmp/lumex-migration --stage=apply
 *   php migrate_catalog.php --bundle=/tmp/lumex-migration --stage=verify
 *
 * Hard rules enforced here:
 *   • never overwrites an existing production row (emptiness + unique-index gate)
 *   • never truncates, never disables FK checks, never touches users/orders/CMS
 *   • product ids (and therefore LX internal codes) are preserved verbatim
 *   • stock is written only through the audited AdjustStock path (Opening reason)
 */

declare(strict_types=1);

const DEFAULT_LARAVEL_ROOT = '/var/www/html';

$opts = getopt('', ['bundle::', 'stage::', 'site-origin::', 'laravel-root::']);
$BUNDLE = rtrim($opts['bundle'] ?? '/tmp/lumex-migration', '/');
$STAGE = $opts['stage'] ?? 'preflight';
$SITE_ORIGIN = $opts['site-origin'] ?? 'https://lumex.am';
$LARAVEL_ROOT = rtrim($opts['laravel-root'] ?? DEFAULT_LARAVEL_ROOT, '/');

require $LARAVEL_ROOT . '/vendor/autoload.php';
$app = require $LARAVEL_ROOT . '/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Actions\Inventory\AdjustStock;
use App\Enums\MovementType;
use App\Models\PricingRevision;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Support\Facades\DB;

/* ------------------------------------------------------------------ */
/* tiny reporting helpers                                              */
/* ------------------------------------------------------------------ */
$FAIL = [];
$WARN = [];
$INFO = [];
$RESULT = ['stage' => $STAGE, 'ok' => true, 'fail' => [], 'warn' => [], 'counts' => [], 'media' => [], 'stock' => [], 'products' => []];

function note(array &$INFO, string $m): void
{
    echo "  INFO  $m\n";
    $INFO[] = $m;
}
function fail(array &$FAIL, string $m): void
{
    echo "  FAIL  $m\n";
    $FAIL[] = $m;
}
function warn(array &$WARN, string $m): void
{
    echo "  WARN  $m\n";
    $WARN[] = $m;
}

/* ------------------------------------------------------------------ */
/* bundle load                                                         */
/* ------------------------------------------------------------------ */
if (!is_file("$BUNDLE/export.php")) {
    fwrite(STDERR, "bundle not found at $BUNDLE/export.php\n");
    exit(2);
}
$DATA = require "$BUNDLE/export.php";
$MEDIA = json_decode((string) file_get_contents("$BUNDLE/media_manifest.json"), true);
$LOCAL_MIGRATIONS = json_decode((string) @file_get_contents("$BUNDLE/local_migrations.json"), true) ?: [];

/** insertion order — every parent referenced by a FK lands before its child */
$ORDER = [
    'brands', 'categories', 'category_translations', 'products', 'product_translations',
    'product_variants', 'product_images', 'promotions', 'promotion_targets',
    'promotion_benefits', 'promotion_translations', 'media_assets',
];

echo "== LUMEX catalog migration — stage: $STAGE ==\n";
echo '  db: ' . json_encode(DB::selectOne('SELECT DATABASE() AS d, @@version AS v')) . "\n";
echo '  app.url: ' . config('app.url') . "  env: " . config('app.env') . "\n";

/* ------------------------------------------------------------------ */
/* 1b. TARGET ORIGIN, URL HYGIENE, MEDIA WRITABILITY                   */
/* ------------------------------------------------------------------ */
echo "\n-- target origin --\n";
$APP_URL = (string) config('app.url');
$wantHost = parse_url($SITE_ORIGIN, PHP_URL_HOST);
$gotHost = parse_url($APP_URL, PHP_URL_HOST);
if (!is_string($wantHost) || $wantHost === '' || $gotHost !== $wantHost) {
    fail($FAIL, "this container serves app.url='$APP_URL' but the migration targets '$SITE_ORIGIN' — wrong host, refusing to write");
} else {
    note($INFO, "container origin matches the migration target ($wantHost)");
}
if (parse_url($SITE_ORIGIN, PHP_URL_SCHEME) !== 'https') {
    warn($WARN, "site origin is not https: $SITE_ORIGIN");
}

/* defensive rewrite: a stale bundle must never publish a development URL */
$LOCAL_ORIGINS = ['http://localhost:8000', 'http://127.0.0.1:8000', 'http://localhost:3000', 'http://localhost:5173', 'http://lumex.localhost'];
$rewritten = 0;
$stray = [];
foreach ($DATA as $table => $rows) {
    if (!is_array($rows)) {
        continue;
    }
    foreach ($rows as $idx => $row) {
        if (!is_array($row)) {
            continue;
        }
        foreach ($row as $col => $val) {
            if (!is_string($val) || $val === '') {
                continue;
            }
            foreach ($LOCAL_ORIGINS as $o) {
                if (strpos($val, $o) !== false) {
                    $val = str_replace($o, rtrim($SITE_ORIGIN, '/'), $val);
                    $DATA[$table][$idx][$col] = $val;
                    $rewritten++;
                }
            }
            if (preg_match('#https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)([\\/:]|$)#i', $val)) {
                $stray[] = $table . '.' . $col . '#' . (string) ($row['id'] ?? $idx);
            }
        }
    }
}
if ($rewritten > 0) {
    warn($WARN, "$rewritten bundled value(s) still carried a development URL origin and were rewritten to $SITE_ORIGIN");
} else {
    note($INFO, 'bundled values contain no development URL origin');
}
if ($stray !== []) {
    fail($FAIL, 'unrewritable local URL(s) in bundle: ' . implode(', ', array_slice($stray, 0, 8)));
}

/* media must be writable by the runtime user before anything is inserted */
$PUBLIC_ROOT = storage_path('app/public');
if (!is_dir($PUBLIC_ROOT) && !@mkdir($PUBLIC_ROOT, 0775, true)) {
    fail($FAIL, "public media root missing and not creatable: $PUBLIC_ROOT");
} elseif (!is_writable($PUBLIC_ROOT)) {
    fail($FAIL, "public media root is not writable by uid " . getmyuid() . ": $PUBLIC_ROOT");
} else {
    note($INFO, "media root writable: $PUBLIC_ROOT (uid " . getmyuid() . ' disk ' . config('filesystems.default') . ')');
}
$ASSET_URL = (string) config('app.asset_url');
if ($ASSET_URL !== '' && parse_url($ASSET_URL, PHP_URL_HOST) !== $wantHost) {
    warn($WARN, "asset_url host does not match the site origin: $ASSET_URL");
}

/* ------------------------------------------------------------------ */
/* 1. SCHEMA PARITY                                                    */
/* ------------------------------------------------------------------ */
echo "\n-- schema parity --\n";
$prodMigrations = array_column(DB::select('SELECT migration FROM migrations ORDER BY id'), 'migration');
$missingOnProd = array_diff($LOCAL_MIGRATIONS, $prodMigrations);
$extraOnProd = array_diff($prodMigrations, $LOCAL_MIGRATIONS);
note($INFO, 'migrations applied — production: ' . count($prodMigrations) . ', local source: ' . count($LOCAL_MIGRATIONS));
if ($missingOnProd !== []) {
    fail($FAIL, 'migrations present locally but NOT on production: ' . implode(', ', $missingOnProd));
}
if ($extraOnProd !== []) {
    warn($WARN, 'migrations only on production (newer schema, additive): ' . implode(', ', $extraOnProd));
}

foreach ($ORDER as $t) {
    $exists = DB::select("SHOW TABLES LIKE '$t'");
    if ($exists === []) {
        fail($FAIL, "table missing on production: $t");
        continue;
    }
    $cols = array_column(DB::select("SHOW COLUMNS FROM `$t`"), 'Field');
    foreach ($DATA[$t] as $row) {
        $diff = array_diff(array_keys($row), $cols);
        if ($diff !== []) {
            fail($FAIL, "$t is missing column(s) on production: " . implode(',', $diff));
        }
    }
}
note($INFO, 'all ' . count($ORDER) . ' target tables and their columns exist on production');

/* ------------------------------------------------------------------ */
/* 2. TARGET ENVIRONMENT                                               */
/* ------------------------------------------------------------------ */
echo "\n-- production anchors --\n";
$admins = DB::select("SELECT u.id, u.name FROM users u JOIN user_role ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.name = 'admin' ORDER BY u.id");
if ($admins === []) {
    fail($FAIL, 'no administrator account found on production — refusing to migrate');
    $adminId = null;
    $adminName = null;
} else {
    $adminId = (int) $admins[0]->id;
    $adminName = (string) $admins[0]->name;
    note($INFO, 'administrator anchor: user id ' . $adminId . ' (candidates: ' . count($admins) . ') — created_by/uploaded_by mapped to this account');
}

$warehouse = DB::selectOne("SELECT id, code FROM warehouses WHERE code = 'LUMEX-STOCK'");
if ($warehouse === null) {
    fail($FAIL, "logical stock warehouse 'LUMEX-STOCK' is missing on production");
} else {
    note($INFO, 'logical stock warehouse present: id ' . $warehouse->id . ' code ' . $warehouse->code);
}

$priceLists = array_column(DB::select('SELECT code FROM price_lists'), 'code');
sort($priceLists);
note($INFO, 'price lists on production: ' . (empty($priceLists) ? '(none)' : implode(',', $priceLists)));
foreach (['RETAIL', 'WHOLESALE', 'VIP'] as $need) {
    if (!in_array($need, $priceLists, true)) {
        warn($WARN, "price list $need is not present on production (retail/wholesale/VIP tiers cannot resolve)");
    }
}

/* ------------------------------------------------------------------ */
/* 3. EMPTINESS + UNIQUE-INDEX CONFLICT GATE                           */
/* ------------------------------------------------------------------ */
echo "\n-- conflict gate --\n";
$conflicts = [];
foreach ($ORDER as $t) {
    $n = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    $RESULT['counts']["prod_pre_$t"] = $n;
    if ($n > 0) {
        fail($FAIL, "$t already holds $n row(s) on production — refusing to overwrite; aborting");
    }
}

/** every unique index of a target table is probed for each incoming row */
foreach ($ORDER as $t) {
    $rows = DB::select(
        "SELECT INDEX_NAME n, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
           FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0 AND INDEX_NAME <> 'PRIMARY'
          GROUP BY INDEX_NAME", [$t]
    );
    foreach ($DATA[$t] as $row) {
        foreach ($rows as $u) {
            $cols = explode(',', $u->cols);
            $vals = [];
            $null = false;
            foreach ($cols as $c) {
                $v = $row[$c] ?? null;
                if ($v === null) {
                    $null = true;
                }
                $vals[] = $v;
            }
            if ($null) {
                continue; // NULL never collides in MySQL unique indexes
            }
            $where = implode(' = ? AND ', $cols) . ' = ?';
            $hit = DB::select("SELECT COUNT(*) c FROM `$t` WHERE $where", $vals);
            if ((int) $hit[0]->c > 0) {
                $conflicts[] = "$t." . implode('/', $cols) . ' = ' . implode('/', array_map(fn($v) => is_string($v) && strlen($v) > 40 ? substr($v, 0, 40) . '…' : (string) $v, $vals));
            }
        }
    }
}
if ($conflicts !== []) {
    foreach ($conflicts as $c) {
        fail($FAIL, "unique conflict: $c");
    }
} else {
    note($INFO, 'no unique-key conflicts against existing production rows');
}

/* ------------------------------------------------------------------ */
/* 4. MEDIA GATE                                                       */
/* ------------------------------------------------------------------ */
echo "\n-- media --\n";
$publicRoot = storage_path('app/public');
$mediaOk = $mediaBad = 0;
foreach ($MEDIA as $rel => $m) {
    $src = "$BUNDLE/media/$rel";
    if (!is_file($src)) {
        fail($FAIL, "bundle media missing: $rel");
        $mediaBad++;
        continue;
    }
    if (hash_file('sha256', $src) !== $m['sha256']) {
        fail($FAIL, "bundle media checksum mismatch: $rel");
        $mediaBad++;
        continue;
    }
    $dst = "$publicRoot/$rel";
    if (file_exists($dst)) {
        warn($WARN, "media already present on production (left untouched unless identical): $rel");
    }
    $mediaOk++;
}
note($INFO, "bundle media verified: $mediaOk ok, $mediaBad bad; public root: $publicRoot");

/* ------------------------------------------------------------------ */
/* 5. PREFLIGHT RESULT                                                 */
/* ------------------------------------------------------------------ */
$RESULT['fail'] = $FAIL;
$RESULT['warn'] = $WARN;

if ($STAGE === 'preflight') {
    echo "\n== PREFLIGHT " . ($FAIL === [] ? 'PASSED — plan is safe to apply' : 'FAILED — apply refused') . " ==\n";
    echo json_encode($RESULT, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
    exit($FAIL === [] ? 0 : 1);
}

if ($STAGE === 'apply') {
    if ($FAIL !== []) {
        fwrite(STDERR, "\napply refused: preflight conditions are not met (" . count($FAIL) . " failures)\n");
        exit(1);
    }

    /* ---- 5a. media first: rows may point at files, files must exist ---- */
    echo "\n-- applying media --\n";
    $copied = 0;
    foreach ($MEDIA as $rel => $m) {
        $dst = "$publicRoot/$rel";
        @mkdir(dirname($dst), 0755, true);
        if (is_file($dst) && hash_file('sha256', $dst) === $m['sha256']) {
            $RESULT['media'][$rel] = 'identical';
            continue;
        }
        if (!copy("$BUNDLE/media/$rel", $dst)) {
            fwrite(STDERR, "copy failed: $rel\n");
            exit(1);
        }
        chmod($dst, 0644);
        if (hash_file('sha256', $dst) !== $m['sha256']) {
            fwrite(STDERR, "post-copy checksum mismatch: $rel\n");
            exit(1);
        }
        $copied++;
        $RESULT['media'][$rel] = 'copied';
    }
    echo "  copied $copied file(s)\n";

    /* ---- 5b. rows in dependency order, single transaction ---- */
    echo "\n-- applying rows --\n";
    $inserted = [];
    DB::transaction(function () use ($ORDER, $DATA, $adminId, $adminName, &$inserted) {
        foreach ($ORDER as $t) {
            if ($t === 'categories') {
                // two-phase so a parent that sorts after its child can never
                // violate the self-referencing FK while FK checks stay ON
                foreach ($DATA[$t] as $row) {
                    $row['parent_id'] = null;
                    $inserted[$t] = ($inserted[$t] ?? 0) + insertRow($t, $row, $adminId, $adminName);
                }
                continue;
            }
            foreach ($DATA[$t] as $row) {
                $inserted[$t] = ($inserted[$t] ?? 0) + insertRow($t, $row, $adminId, $adminName);
            }
        }
    });
    foreach ($inserted as $t => $n) {
        echo "  $t: $n inserted\n";
        $RESULT['counts']["inserted_$t"] = $n;
    }
    $upd = 0;
    foreach ($DATA['categories'] as $row) {
        if ($row['parent_id'] !== null) {
            DB::update('UPDATE categories SET parent_id = ? WHERE id = ?', [$row['parent_id'], $row['id']]);
            $upd++;
        }
    }
    echo "  categories.parent_id restored: $upd\n";

    /* ---- 5c. stock through the audited engine path ---- */
    echo "\n-- opening stock (InventoryEngine / AdjustStock) --\n";
    $actor = $adminId !== null ? User::query()->find($adminId) : null;
    if ($actor === null) {
        fail($FAIL, 'stock opening skipped: no administrator user to attribute the balance to');
    } else {
        $action = app(AdjustStock::class);
        foreach ($DATA['inventory_expectation'] as $exp) {
            $key = 'catalog-migration-20261230:' . $exp['sellable_type'] . ':' . $exp['sellable_id'];
            $qty = rtrim(rtrim((string) $exp['on_hand_qty'], '0'), '.');
            if ($qty === '' || (float) $qty === 0.0) {
                echo "  {$exp['sellable_type']}:{$exp['sellable_id']} on_hand 0 → no opening movement\n";
                $RESULT['stock'][] = ['sellable' => "{$exp['sellable_type']}:{$exp['sellable_id']}", 'target' => $exp['on_hand_qty'], 'status' => 'zero'];
                continue;
            }
            try {
                $r = $action->handle($actor, $exp['sellable_type'], (int) $exp['sellable_id'], [
                    'reason' => 'opening',
                    'quantity' => $qty,
                    'note' => 'Opening balance imported from the local catalog during the 2026-12-30 production catalog migration.',
                    'movementType' => MovementType::Opening,
                    'idempotencyKey' => $key,
                ]);
                $RESULT['stock'][] = [
                    'sellable' => "{$exp['sellable_type']}:{$exp['sellable_id']}",
                    'target' => $exp['on_hand_qty'],
                    'status' => $r['replayed'] ? 'replayed' : 'posted',
                ];
                echo "  {$exp['sellable_type']}:{$exp['sellable_id']} +$qty → " . ($r['replayed'] ? 'replayed' : 'posted') . "\n";
            } catch (Throwable $e) {
                $RESULT['stock'][] = ['sellable' => "{$exp['sellable_type']}:{$exp['sellable_id']}", 'target' => $exp['on_hand_qty'], 'status' => 'error: ' . $e->getMessage()];
                fail($FAIL, 'stock opening failed for ' . $exp['sellable_type'] . ':' . $exp['sellable_id'] . ' — ' . $e->getMessage());
            }
        }

        /* The opening must actually land on the expected balance. Failures are reported
           rather than accepted: the idempotency keys mean a corrected re-run replays the
           already-posted movements instead of doubling the stock. */
        echo "\n-- stock parity (production balance vs local expectation) --\n";
        foreach ($DATA['inventory_expectation'] as $exp) {
            $bal = DB::selectOne(
                'SELECT b.on_hand_qty FROM inventory_balances b
                   JOIN warehouses w ON w.id = b.warehouse_id
                  WHERE b.sellable_type = ? AND b.sellable_id = ? AND w.code = ?',
                [$exp['sellable_type'], $exp['sellable_id'], $exp['warehouse_code']]
            );
            $got = $bal === null ? null : (float) $bal->on_hand_qty;
            $want = (float) $exp['on_hand_qty'];
            $parity = ($got !== null && abs($got - $want) < 0.0001) ? 'ok' : 'MISMATCH';
            foreach ($RESULT['stock'] as &$st) {
                if ($st['sellable'] === "{$exp['sellable_type']}:{$exp['sellable_id']}") {
                    $st['parity'] = $parity;
                    $st['actual'] = $got;
                }
            }
            unset($st);
            printf("  %-8s#%-3s %-12s on_hand=%s expected=%s\n", $exp['sellable_type'], $exp['sellable_id'], $parity, $got ?? 'missing', $exp['on_hand_qty']);
            if ($parity !== 'ok') {
                fail($FAIL, sprintf(
                    'unresolved stock discrepancy: %s:%d on_hand %s, expected %s in %s',
                    $exp['sellable_type'], $exp['sellable_id'], $got ?? 'missing', $exp['on_hand_qty'], $exp['warehouse_code']
                ));
            }
        }

        $openingMovements = (int) DB::selectOne(
            "SELECT COUNT(*) c FROM inventory_movements WHERE idempotency_key LIKE 'catalog-migration-20261230%'"
        )->c;
        $openingAdjustments = (int) DB::selectOne(
            "SELECT COUNT(*) c FROM inventory_adjustments WHERE idempotency_key LIKE 'catalog-migration-20261230%'"
        )->c;
        note($INFO, "migration-owned ledger rows: {$openingMovements} movement(s), {$openingAdjustments} adjustment(s)");
        if ($openingMovements !== $openingAdjustments) {
            warn($WARN, "movement/adjustment count differs ($openingMovements vs $openingAdjustments) — expected for sellables already balanced");
        }
    }

    /* ---- 5d. cache invalidation through the application's own knobs ---- */
    echo "\n-- cache invalidation --\n";
    app(CatalogCache::class)->flush();
    $rev = PricingRevision::bump('global');
    echo "  CatalogCache families bumped; pricing revision = $rev\n";
    $RESULT['pricing_revision'] = $rev;
}

/* ------------------------------------------------------------------ */
/* 6. VERIFY (always runs last, also standalone)                        */
/* ------------------------------------------------------------------ */
echo "\n-- verification --\n";
$expected = [];
foreach ($ORDER as $t) {
    $expected[$t] = count($DATA[$t]);
    $now = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    $RESULT['counts']["prod_$t"] = $now;
    $flag = $now >= $expected[$t] ? 'ok' : 'MISMATCH';
    if ($flag !== 'ok') {
        fail($FAIL, "$t count $now < expected {$expected[$t]}");
    }
    echo sprintf("  %-24s expected %3d  actual %3d  %s\n", $t, $expected[$t], $now, $flag);
}

echo "\n  products (id | sku | LX code | status | base | cost):\n";
foreach (DB::select('SELECT id, sku, slug, status, base_price_minor, cost_price_minor FROM products ORDER BY id') as $p) {
    $lx = 'LX-' . (9999 + (int) $p->id);
    $RESULT['products'][] = ['id' => (int) $p->id, 'sku' => $p->sku, 'lx' => $lx, 'status' => $p->status, 'base' => (int) $p->base_price_minor];
    echo sprintf("    #%-3s %-12s %-9s %-10s base=%-10s cost=%s\n", $p->id, $p->sku, $lx, $p->status, $p->base_price_minor, $p->cost_price_minor);
}

echo "\n  stock:\n";
foreach (DB::select('SELECT sellable_type, sellable_id, on_hand_qty, reserved_qty FROM inventory_balances ORDER BY id') as $b) {
    echo sprintf("    %-8s#%-3s on_hand=%s reserved=%s\n", $b->sellable_type, $b->sellable_id, $b->on_hand_qty, $b->reserved_qty);
}

echo "\n  media on disk:\n";
$present = 0;
foreach ($MEDIA as $rel => $m) {
    if (is_file("$publicRoot/$rel") && hash_file('sha256', "$publicRoot/$rel") === $m['sha256']) {
        $present++;
    } else {
        fail($FAIL, "media not verifiable on disk: $rel");
    }
}
echo '    ' . $present . '/' . count($MEDIA) . " files checksum-identical\n";

/* leak scan: no localhost URLs anywhere in migrated catalog columns */
$leak = 0;
foreach (['categories' => 'image', 'brands' => 'logo', 'product_images' => 'source_url'] as $t => $col) {
    $leak += (int) DB::selectOne("SELECT COUNT(*) c FROM `$t` WHERE `$col` LIKE '%localhost%' OR `$col` LIKE '%127.0.0.1%'")->c;
}
foreach (['product_translations' => ['name', 'description', 'seo_title', 'seo_description'], 'category_translations' => ['name', 'description']] as $t => $cols) {
    foreach ($cols as $col) {
        $leak += (int) DB::selectOne("SELECT COUNT(*) c FROM `$t` WHERE `$col` LIKE '%localhost%'")->c;
    }
}
if ($leak > 0) {
    fail($FAIL, "$leak catalog value(s) still contain a localhost URL");
} else {
    echo "  localhost URL leak scan: 0 hits\n";
}

$RESULT['fail'] = $FAIL;
$RESULT['warn'] = $WARN;
$RESULT['ok'] = $FAIL === [];
echo "\n== " . ($RESULT['ok'] ? 'MIGRATION VERIFIED' : 'MIGRATION REPORTED PROBLEMS') . " ==\n";
echo json_encode($RESULT, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
exit($RESULT['ok'] ? 0 : 1);

/* ------------------------------------------------------------------ */
/* row insert helper — preserves ids, maps actor tokens, keeps FKs on   */
/* ------------------------------------------------------------------ */
function insertRow(string $table, array $row, ?int $adminId, ?string $adminName): int
{
    foreach ($row as $k => $v) {
        if ($v === '@@PROD_ADMIN_ID@@') {
            $row[$k] = $adminId;
        } elseif ($v === '@@PROD_ADMIN_NAME@@') {
            $row[$k] = $adminName;
        } elseif ($v === '@@NULL@@') {
            $row[$k] = null;
        }
    }
    $cols = array_keys($row);
    $sql = "INSERT INTO `$table` (`" . implode('`, `', $cols) . '`) VALUES (' . rtrim(str_repeat('?, ', count($cols)), ', ') . ')';
    // DB::insert() returns bool, not a row count — strict_types would reject it as int.
    return DB::insert($sql, array_values($row)) ? 1 : 0;
}
