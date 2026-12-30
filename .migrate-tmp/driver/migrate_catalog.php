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
 *   • media_assets is production-owned: it is merged additively — an identical
 *     asset is reused, a conflicting one is re-keyed to a derived uuid/path
 *     (deterministic, so a later run recognises its own work instead of writing
 *     a second copy), and existing rows, files and CMS references are never replaced
 *   • every other target table must still be empty before anything is written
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
$RESULT = ['stage' => $STAGE, 'ok' => false, 'fail' => [], 'warn' => [], 'counts' => [], 'media' => [], 'stock' => [], 'products' => []];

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

/**
 * Target tables production may already own rows in. They are exempt from the
 * blanket emptiness requirement and are merged additively (§4b). Every other
 * target table must still be empty before the driver writes a single row.
 */
$SHARED_ADDITIVE = ['media_assets'];

/**
 * Tables the migration must never write. Their counts are captured beforehand
 * and compared afterwards, so “the CMS and identity content is intact” stays
 * evidence rather than intent. Live storefront traffic can legitimately grow
 * orders and carts, so there a decrease fails while an increase only warns;
 * admin-owned tables may not move at all. The anchors the migration only reads
 * (the logical stock warehouse, the price lists) belong to the strict group too:
 * nothing here creates or retires either of them.
 */
$PROTECTED_STRICT = ['content_records', 'store_settings', 'warehouses', 'price_lists'];
$PROTECTED_TOLERANT = ['users', 'roles', 'orders', 'order_items', 'carts', 'cart_items'];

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
/* 3. EMPTINESS GATE (production-owned tables merge additively)        */
/* ------------------------------------------------------------------ */
echo "\n-- conflict gate --\n";
$baseline = [];
foreach ($ORDER as $t) {
    $n = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    $RESULT['counts']["prod_pre_$t"] = $n;
    $baseline[$t] = $n;
    /* the emptiness gate authorizes a write; a verification run writes nothing and is
       expected to find the migrated rows exactly where this gate would complain */
    if ($n > 0 && !in_array($t, $SHARED_ADDITIVE, true) && $STAGE !== 'verify') {
        fail($FAIL, "$t already holds $n row(s) on production — refusing to overwrite; aborting");
    }
}
if ($STAGE === 'verify') {
    note($INFO, 'emptiness gate not applied — verifying an already migrated database');
}
foreach ($SHARED_ADDITIVE as $t) {
    if (($baseline[$t] ?? 0) > 0) {
        note($INFO, "$t is production-owned (" . $baseline[$t] . " existing row(s)) — merged additively, never overwritten");
    }
}

/** counts of the tables this migration must never write, taken before any write */
$protectedPre = [];
foreach (array_merge($PROTECTED_STRICT, $PROTECTED_TOLERANT) as $t) {
    if (DB::select("SHOW TABLES LIKE '$t'") === []) {
        continue;
    }
    $protectedPre[$t] = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    $RESULT['counts']["protected_pre_$t"] = $protectedPre[$t];
}
note($INFO, 'protected tables (never written here): ' . json_encode($protectedPre, JSON_UNESCAPED_SLASHES));

/* ------------------------------------------------------------------ */
/* 4. MEDIA MERGE PLAN — additive; production media is never replaced   */
/* ------------------------------------------------------------------ */
echo "\n-- media merge plan --\n";
$publicRoot = storage_path('app/public');

/* the staged bytes are the unit of identity, so they are verified first */
$bundleSha = [];
foreach ($MEDIA as $rel => $m) {
    $src = "$BUNDLE/media/$rel";
    if (!is_file($src)) {
        fail($FAIL, "bundle media missing: $rel");
        continue;
    }
    if (!hash_equals((string) ($m['sha256'] ?? ''), (string) hash_file('sha256', $src))) {
        fail($FAIL, "bundle media checksum mismatch: $rel");
        continue;
    }
    if (isset($m['bytes']) && (int) $m['bytes'] !== (int) filesize($src)) {
        fail($FAIL, "bundle media size mismatch: $rel");
        continue;
    }
    $bundleSha[$rel] = (string) $m['sha256'];
}
note($INFO, 'bundle media readable: ' . count($bundleSha) . '/' . count($MEDIA) . " checksum-identical; public root: $publicRoot");

/* what production already owns, as rows */
$prodMedia = DB::select('SELECT id, uuid, disk, path, preview_path, mime, bytes FROM media_assets');
$mediaByUuid = $mediaByPath = $mediaIdUsed = [];
foreach ($prodMedia as $r) {
    $mediaByUuid[(string) $r->uuid] = $r;
    $mediaByPath[$r->disk . '|' . $r->path] = $r;
    $mediaIdUsed[(int) $r->id] = true;
}
$maxMediaId = $mediaIdUsed === [] ? 0 : max(array_keys($mediaIdUsed));
note($INFO, ($STAGE === 'verify' ? 'library rows already registered: ' : 'production-owned media: ')
    . count($prodMedia) . ' row(s), max id ' . $maxMediaId . ' — all preserved verbatim');

/** sha of a file already on the public disk: null absent, false present but unreadable */
$diskSha = function (string $rel) use ($publicRoot) {
    $f = "$publicRoot/$rel";
    if (!file_exists($f)) {
        return null;
    }
    if (!is_file($f)) {
        return false;
    }
    $h = @hash_file('sha256', $f);
    return $h === false ? false : $h;
};

$claimedRel = [];   // final rel paths the plan intends to occupy
$claimedUuid = [];  // final uuids the plan intends to occupy
$plannedIds = [];   // numeric ids the plan hands to its own rows
$diskBefore = [];   // rel => sha256 of the file production already held (null = absent)

/* A re-keyed asset must be reproducible. Its replacement identity is derived from the
   bundled uuid, so the preflight log predicts exactly what apply writes, a later stage run
   recognises its own work instead of inventing new names, and no path depends on chance. */
$deriveUuid = static function (string $seed, int $n): string {
    $hex = substr(hash('sha1', 'lumex-catalog-rekey|' . $seed . '|' . $n), 0, 32);
    $hex[12] = '5';                                     // version 5: name-derived
    $hex[16] = dechex((hexdec($hex[16]) & 0x3) | 0x8);  // RFC 4122 variant
    return substr($hex, 0, 8) . '-' . substr($hex, 8, 4) . '-' . substr($hex, 12, 4)
        . '-' . substr($hex, 16, 4) . '-' . substr($hex, 20, 12);
};

/** the library keeps one asset per folder as <uuid>.<ext>, so the path follows the uuid */
$deriveRel = static function (string $rel, string $uuid): string {
    $dir = trim(str_replace('\\', '/', dirname($rel)), '.');
    $ext = strtolower((string) pathinfo($rel, PATHINFO_EXTENSION));
    $ext = $ext === '' ? 'bin' : $ext;
    return ($dir === '' ? '' : $dir . '/') . $uuid . '.' . $ext;
};

/**
 * one candidate (uuid, path) slot measured against the production snapshot:
 *   'occupied' a single existing row carries both and its bytes are identical  -> reuse
 *   'restore'  the same, but the bytes are missing from the disk             -> file only
 *   'free'     no row, no file and no sibling plan entry occupies it          -> insert
 *   null       a foreign row, a foreign/unreadable file or a claimed slot     -> next slot
 */
$slotState = function (string $cu, string $cp, string $disk, string $want) use (
    $mediaByUuid, $mediaByPath, $diskSha, &$claimedRel, &$claimedUuid
): ?string {
    $byU = $mediaByUuid[$cu] ?? null;
    $byP = $mediaByPath[$disk . '|' . $cp] ?? null;
    $onDisk = $diskSha($cp);
    if ($byU !== null && $byP !== null && (int) $byU->id === (int) $byP->id) {
        if ($onDisk === $want) {
            return 'occupied';
        }
        return $onDisk === null ? 'restore' : null;
    }
    if ($byU !== null || $byP !== null || $onDisk !== null
        || isset($claimedRel[$cp]) || isset($claimedUuid[$cu])) {
        return null;
    }
    return 'free';
};

/** why a slot is unusable, in operator terms */
$slotBlockers = function (string $cu, string $cp, string $disk) use (
    $mediaByUuid, $mediaByPath, $diskSha, &$claimedRel, &$claimedUuid
): array {
    $out = [];
    if (isset($claimedUuid[$cu]) || isset($claimedRel[$cp])) {
        return ['slot already taken by another bundled row'];
    }
    $byU = $mediaByUuid[$cu] ?? null;
    $byP = $mediaByPath[$disk . '|' . $cp] ?? null;
    $onDisk = $diskSha($cp);
    if ($byU !== null) {
        $out[] = 'uuid owned by production media id ' . (int) $byU->id;
    }
    if ($byP !== null) {
        $out[] = 'path owned by production media id ' . (int) $byP->id;
    }
    if ($onDisk === false) {
        $out[] = "an unreadable entry already sits at $cp";
    } elseif ($onDisk !== null) {
        $out[] = "a different file already sits at $cp";
    }
    return $out;
};

/** a free storage path no production row, production file or planned sibling occupies */
$freshRel = function (string $rel, string $disk, ?string $sha = null) use ($mediaByPath, &$claimedRel, $diskSha, $deriveUuid, $deriveRel) {
    $seed = (string) pathinfo($rel, PATHINFO_FILENAME);
    for ($try = 1; $try <= 60; $try++) {
        $cand = $deriveRel($rel, $deriveUuid($seed, $try));
        $on = $diskSha($cand);
        if ($on === false) {
            continue;                                  // unreadable: never assumed to be ours
        }
        if ($on !== null) {
            /* the exact bundled bytes already sitting there were written by this
               migration earlier — repoint at them instead of duplicating the file */
            if ($sha !== null && $on === $sha && !isset($mediaByPath[$disk . '|' . $cand])) {
                $claimedRel[$cand] = true;
                return $cand;
            }
            continue;
        }
        if (!isset($mediaByPath[$disk . '|' . $cand]) && !isset($claimedRel[$cand])) {
            $claimedRel[$cand] = true;
            return $cand;
        }
    }
    return null;
};

/* gallery and library paths already registered on production: fingerprint them, so
   “nothing existing was replaced” is proven afterwards instead of promised */
foreach ($prodMedia as $r) {
    foreach (array_filter([(string) $r->path, (string) ($r->preview_path ?? '')]) as $rel) {
        if (!array_key_exists($rel, $diskBefore)) {
            $diskBefore[$rel] = $diskSha($rel);
        }
    }
}

$mediaPlan = [];                                  // bundle row index => decision
$idMap = $uuidMap = $pathMap = [];
$srcConsumed = $finalUuids = $finalRels = [];
$reused = $restored = $planned = $remapped = 0;

foreach ($DATA['media_assets'] as $i => $row) {
    $disk = (string) ($row['disk'] ?? 'public');
    $rel = (string) $row['path'];
    $uuid = (string) $row['uuid'];
    $bid = (int) $row['id'];
    $want = $bundleSha[$rel] ?? null;
    $onDisk = $diskSha($rel);

    if ($want === null) {
        fail($FAIL, "bundled media row #$bid points at a file the bundle does not carry: $rel");
        continue;
    }

    $previewRel = $row['preview_path'] === null ? null : (string) $row['preview_path'];
    $previewWant = $previewRel === null ? null : ($bundleSha[$previewRel] ?? null);
    if ($previewRel !== null && $previewWant === null) {
        fail($FAIL, "bundled media row #$bid points at a preview the bundle does not carry: $previewRel");
        continue;
    }

    /* fingerprint what production holds at the bundled locations before anything is decided */
    $diskBefore[$rel] = $onDisk;
    if ($previewRel !== null) {
        $diskBefore[$previewRel] = $diskSha($previewRel);
    }
    $originalBlockers = $slotBlockers($uuid, $rel, $disk);

    /* Walk the deterministic identity chain: slot 0 is the bundled identity, later slots are
       derived from it. The walk stops at the first slot production either already carries
       (an identical asset, or this migration's own earlier work) or does not occupy. */
    $decision = null;
    for ($n = 0; $n <= 60; $n++) {
        $cu = $n === 0 ? $uuid : $deriveUuid($uuid, $n);
        $cp = $n === 0 ? $rel : $deriveRel($rel, $cu);
        $cpp = $previewRel === null ? null : ($n === 0 ? $previewRel : $deriveRel($previewRel, $cu));
        if ($cpp !== null && (isset($mediaByPath[$disk . '|' . $cpp]) || isset($claimedRel[$cpp])
            || $diskSha($cpp) !== null)) {
            continue;      // a production row, a production file or a sibling owns the preview
        }
        $state = $slotState($cu, $cp, $disk, $want);
        if ($state === null) {
            continue;
        }
        $holder = $mediaByUuid[$cu] ?? null;

        if ($state === 'occupied') {
            /* one row already carries this uuid and this path with the bundled bytes:
               reuse it — insert nothing, copy nothing, rename nothing */
            $decision = [
                'action' => 'reuse', 'why' => $n === 0 ? [] : ['registered by this migration'],
                'copy' => [], 'src' => $rel, 'srcPreview' => $previewRel, 'disk' => $disk,
                'finalId' => (int) $holder->id, 'finalUuid' => $cu, 'finalRel' => $cp, 'finalPreview' => $cpp,
            ];
            $claimedUuid[$cu] = true;
            $claimedRel[$cp] = true;
            if ($cpp !== null) {
                $claimedRel[$cpp] = true;
            }
            $reused++;
            if ((string) $holder->mime !== (string) $row['mime'] || (int) $holder->bytes !== (int) $row['bytes']) {
                warn($WARN, "reused production media id {$holder->id} carries a different mime/bytes than the bundle — the production values are kept");
            }
            break;
        }

        if ($state === 'restore' && (string) $holder->mime === (string) $row['mime']
            && (int) $holder->bytes === (int) $row['bytes']) {
            /* the row exists but its bytes are gone from the disk: place them, touch no row */
            $decision = [
                'action' => 'restore-file', 'why' => [], 'src' => $rel, 'srcPreview' => $previewRel, 'disk' => $disk,
                'finalId' => (int) $holder->id, 'finalUuid' => $cu, 'finalRel' => $cp, 'finalPreview' => $cpp,
                'copy' => [$cp => ['src' => $rel, 'sha' => $want]],
            ];
            if ($cpp !== null && $previewWant !== null) {
                $decision['copy'][$cpp] = ['src' => $previewRel, 'sha' => $previewWant];
            }
            $claimedUuid[$cu] = true;
            $claimedRel[$cp] = true;
            if ($cpp !== null) {
                $claimedRel[$cpp] = true;
            }
            $restored++;
            warn($WARN, "production media id {$holder->id} (uuid $cu) has no file on disk — the bundle's identical bytes are placed at $cp");
            break;
        }

        if ($state === 'free') {
            $decision = [
                'action' => 'insert', 'why' => $n === 0 ? [] : $originalBlockers,
                'src' => $rel, 'srcPreview' => $previewRel, 'disk' => $disk,
                'finalId' => $bid, 'finalUuid' => $cu, 'finalRel' => $cp, 'finalPreview' => $cpp,
                'copy' => [$cp => ['src' => $rel, 'sha' => $want]],
            ];
            if ($cpp !== null && $previewWant !== null) {
                $decision['copy'][$cpp] = ['src' => $previewRel, 'sha' => $previewWant];
            }
            $claimedUuid[$cu] = true;
            $claimedRel[$cp] = true;
            if ($cpp !== null) {
                $claimedRel[$cpp] = true;
            }
            $remapped += count($decision['why']);

            if (isset($mediaIdUsed[$bid]) || isset($plannedIds[$bid])) {
                /* nothing foreign-keys to media_assets.id and the library addresses assets
                   by uuid everywhere, so handing our own row a free numeric id is safe */
                $free = $maxMediaId;
                do {
                    $free++;
                } while (isset($mediaIdUsed[$free]) || isset($plannedIds[$free]));
                $decision['why'][] = "production already uses id $bid";
                $decision['finalId'] = $free;
                $plannedIds[$free] = true;
                $remapped++;
            } else {
                $plannedIds[$bid] = true;
            }
            $planned++;
            break;
        }
    }

    if ($decision === null) {
        fail($FAIL, "no compatible media slot could be found for bundled row #$bid ($rel) — production is not overwritten");
        continue;
    }

    $mediaPlan[$i] = $decision;
    $idMap[$bid] = $decision['finalId'];
    $uuidMap[$uuid] = $decision['finalUuid'];
    $pathMap[$rel] = $decision['finalRel'];
    $srcConsumed[$rel] = true;
    if ($previewRel !== null) {
        $pathMap[$previewRel] = $decision['finalPreview'];
        $srcConsumed[$previewRel] = true;
    }
    $finalUuids[] = $decision['finalUuid'];
    $finalRels[] = $decision['finalRel'];
    if ($decision['finalPreview'] !== null) {
        $finalRels[] = $decision['finalPreview'];
    }

    printf("  #%-4s %-13s %s%s\n", $bid, $decision['action'], basename($decision['finalRel']),
        $decision['why'] === [] ? '' : '  <- ' . implode('; ', $decision['why']));
    $RESULT['media'][] = "#$bid {$decision['action']} -> id {$decision['finalId']} uuid {$decision['finalUuid']} path {$decision['finalRel']}"
        . ($decision['why'] === [] ? '' : (' (' . implode('; ', $decision['why']) . ')'));
}

/* gallery files are not library rows but share the same disk: same rule */
foreach ($bundleSha as $rel => $sha) {
    if (isset($srcConsumed[$rel])) {
        continue;
    }
    $on = $diskSha($rel);
    $diskBefore[$rel] = $on;
    if ($on === null || $on === $sha) {
        $claimedRel[$rel] = true;   // absent, or already byte-identical: nothing to reconcile
        continue;
    }
    /* gallery files live on the public disk, the same disk product_images rows declare */
    $fresh = $freshRel($rel, 'public', $sha);
    if ($fresh === null) {
        fail($FAIL, "no free storage path could be allocated for bundled file $rel");
        continue;
    }
    $pathMap[$rel] = $fresh;
    warn($WARN, $diskSha($fresh) === $sha
        ? "production holds a different file at $rel — the bundled bytes are already registered at $fresh, nothing is rewritten"
        : "production already holds a different file at $rel — the bundled copy is written to $fresh and the catalog rows are repointed");
    $remapped++;
}

/* repoint every bundled value that addresses media by path or uuid.
   categories.image / brands.logo hold absolute URLs, product_images.path a disk
   relative path, media_assets.uuid an identifier: one substring pass covers all. */
$replace = [];
foreach ($pathMap as $orig => $final) {
    if ($orig !== $final) {
        $replace[$orig] = $final;
    }
}
foreach ($uuidMap as $orig => $final) {
    if ($orig !== $final) {
        $replace[$orig] = $final;
    }
}
$rewrittenRefs = 0;
if ($replace !== []) {
    foreach ($DATA as $t => $rows) {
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
                $new = strtr($val, $replace);
                if ($new !== $val) {
                    $DATA[$t][$idx][$col] = $new;
                    $rewrittenRefs++;
                }
            }
        }
    }
    echo "  repointed $rewrittenRefs bundled value(s) to the final media paths/uuids\n";
}

/* the plan is authoritative for the library rows themselves */
$mediaInsertRows = [];
foreach ($DATA['media_assets'] as $i => $row) {
    if (!isset($mediaPlan[$i])) {
        continue;
    }
    $p = $mediaPlan[$i];
    $DATA['media_assets'][$i]['id'] = $p['finalId'];
    $DATA['media_assets'][$i]['uuid'] = $p['finalUuid'];
    $DATA['media_assets'][$i]['path'] = $p['finalRel'];
    $DATA['media_assets'][$i]['preview_path'] = $p['finalPreview'];
    if ($p['action'] === 'insert') {
        $mediaInsertRows[] = $DATA['media_assets'][$i];
    }
}

/* promotions are the one catalog table that can name a library row directly */
foreach ($DATA['promotions'] as $p) {
    $ref = $p['media_ref'] ?? null;
    if (is_string($ref) && ctype_digit($ref) && isset($idMap[(int) $ref]) && $idMap[(int) $ref] !== (int) $ref) {
        warn($WARN, 'promotion ' . $p['id'] . " carries media_ref $ref, remapped to id {$idMap[(int) $ref]} by the plan — media ids are not foreign keys, verify the banner resolves");
    }
}

/* self-check: the plan must be internally consistent and clash with nothing */
$seenUuid = $seenRel = [];
foreach ($mediaPlan as $i => $p) {
    if (isset($seenUuid[$p['finalUuid']])) {
        fail($FAIL, 'media plan resolves twice to uuid ' . $p['finalUuid']);
    }
    $seenUuid[$p['finalUuid']] = true;
    foreach (array_merge([$p['finalRel']], array_filter([$p['finalPreview']])) as $rel) {
        if (isset($seenRel[$rel]) && $seenRel[$rel] !== $i) {
            fail($FAIL, "media plan would write two assets to $rel");
        }
        $seenRel[$rel] = $i;
    }
    if ($p['action'] !== 'insert') {
        continue;
    }
    if (isset($mediaIdUsed[$p['finalId']])) {
        fail($FAIL, "media plan would insert id {$p['finalId']}, already used on production");
    }
    if (isset($mediaByPath[$p['disk'] . '|' . $p['finalRel']])) {
        fail($FAIL, "media plan would insert a row at path {$p['finalRel']}, already registered on production");
    }
    if (isset($mediaByUuid[$p['finalUuid']])) {
        fail($FAIL, "media plan would insert a row with uuid {$p['finalUuid']}, already registered on production");
    }
}

/* production CMS content addresses the library by uuid; it stays read-only here */
$cmsOverlap = 0;
if (isset($protectedPre['content_records']) && $replace !== []) {
    foreach (DB::select('SELECT id, data FROM content_records') as $c) {
        foreach (array_keys($replace) as $needle) {
            if (strpos((string) $c->data, (string) $needle) !== false) {
                $cmsOverlap++;
                break;
            }
        }
    }
    if ($cmsOverlap > 0) {
        warn($WARN, "$cmsOverlap production content record(s) mention a re-keyed media path/uuid — they are deliberately left untouched and keep addressing the existing production asset");
    } else {
        note($INFO, 'no production content record references a re-keyed media path or uuid');
    }
}

note($INFO, "media plan: $reused reused, $restored file-only restore, $planned to insert; $remapped conflict(s) reconciled without touching production");
$RESULT['counts']['media_reused'] = $reused;
$RESULT['counts']['media_restored'] = $restored;
$RESULT['counts']['media_insert_plan'] = $planned;

/* ------------------------------------------------------------------ */
/* 4b. UNIQUE-INDEX + PRIMARY-KEY CONFLICT PROBE (against the plan)     */
/* ------------------------------------------------------------------ */
$conflicts = [];
if ($STAGE === 'verify') {
    /* same reasoning as the emptiness gate: the probe protects a write, and the rows it
       would flag here are the migration's own rows sitting in their target tables */
    note($INFO, 'unique/primary conflict probe not applied — verifying an already migrated database');
} else {
    foreach ($ORDER as $t) {
        $incoming = $t === 'media_assets' ? $mediaInsertRows : $DATA[$t];
        $rows = DB::select(
            "SELECT INDEX_NAME n, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols
               FROM information_schema.STATISTICS
              WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0
              GROUP BY INDEX_NAME", [$t]
        );
        foreach ($incoming as $row) {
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
                /* the PRIMARY key is probed as well: an additive merge into a table that
                   is not emptiness-gated can collide on id and would abort the apply */
                $where = implode(' = ? AND ', $cols) . ' = ?';
                $hit = DB::select("SELECT COUNT(*) c FROM `$t` WHERE $where", $vals);
                if ((int) $hit[0]->c > 0) {
                    $conflicts[] = ($u->n === 'PRIMARY' ? 'primary-key' : 'unique') . " conflict: $t." . implode('/', $cols) . ' = ' . implode('/', array_map(fn($v) => is_string($v) && strlen($v) > 40 ? substr($v, 0, 40) . '…' : (string) $v, $vals));
                }
            }
        }
    }
    if ($conflicts !== []) {
        foreach (array_unique($conflicts) as $c) {
            fail($FAIL, $c);
        }
    } else {
        note($INFO, 'no unique-key or primary-key conflicts between the plan and existing production rows');
    }
}

/* ------------------------------------------------------------------ */
/* 5. PREFLIGHT RESULT                                                 */
/* ------------------------------------------------------------------ */
$RESULT['fail'] = $FAIL;
$RESULT['warn'] = $WARN;
$RESULT['ok'] = $FAIL === [];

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

    /* ---- 5a. media first: rows may point at files, files must exist ----
           only the destinations the plan reserved are written, and a destination that
           turned out to hold foreign bytes is never replaced —— the run stops instead. */
    echo "\n-- applying media --\n";
    $copies = [];   // final rel => ['src' => bundled rel, 'sha' => expected sha256]
    foreach ($mediaPlan as $p) {
        foreach ($p['copy'] as $dstRel => $c) {
            $copies[$dstRel] = $c;
        }
    }
    foreach ($bundleSha as $rel => $sha) {
        if (isset($srcConsumed[$rel])) {
            continue;   // already scheduled by a library row (including its preview)
        }
        $final = $pathMap[$rel] ?? $rel;
        if ($diskSha($final) === $sha) {
            continue;   // byte-identical already on disk: nothing to write
        }
        $copies[$final] = ['src' => $rel, 'sha' => $sha];
    }
    $copied = 0;
    foreach ($copies as $dstRel => $c) {
        $dst = "$publicRoot/$dstRel";
        if ($diskSha($dstRel) !== null) {
            fwrite(STDERR, "refusing to overwrite a different file at $dstRel (it appeared after the plan was built)\n");
            exit(1);
        }
        @mkdir(dirname($dst), 0775, true);
        if (!copy("$BUNDLE/media/{$c['src']}", $dst)) {
            fwrite(STDERR, "copy failed: {$c['src']} -> $dstRel\n");
            exit(1);
        }
        chmod($dst, 0644);
        if (hash_file('sha256', $dst) !== $c['sha']) {
            fwrite(STDERR, "post-copy checksum mismatch: $dstRel\n");
            exit(1);
        }
        $copied++;
        echo "  copied {$c['src']} -> $dstRel\n";
    }
    echo "  $copied file(s) written, " . count($mediaPlan) . " library row(s) planned: "
        . $reused . " reused, " . $restored . " file-only restored, " . $planned . " inserted\n";
    $RESULT['counts']['media_files_copied'] = $copied;

    /* ---- 5b. rows in dependency order, single transaction ---- */
    echo "\n-- applying rows --\n";
    $inserted = [];
    DB::transaction(function () use ($ORDER, $DATA, $adminId, $adminName, $mediaPlan, &$inserted) {
        foreach ($ORDER as $t) {
            foreach ($DATA[$t] as $i => $row) {
                if ($t === 'media_assets' && (!isset($mediaPlan[$i]) || $mediaPlan[$i]['action'] !== 'insert')) {
                    // reused (or file-only restored) asset: the production row remains authoritative
                    continue;
                }
                if ($t === 'categories') {
                    // two-phase so a parent that sorts after its child can never
                    // violate the self-referencing FK while FK checks stay ON
                    $row['parent_id'] = null;
                }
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
        /* inventory is shared with the live storefront: an opening is additive, so any
           balance already on production is reported before it moves (parity is proven
           afterwards, and the idempotency keys keep a re-run from double-posting) */
        $preBalances = (int) DB::selectOne('SELECT COUNT(*) c FROM inventory_balances')->c;
        $preNonZero = (int) DB::selectOne('SELECT COUNT(*) c FROM inventory_balances WHERE on_hand_qty <> 0')->c;
        if ($preBalances > 0) {
            warn($WARN, "production already carries $preBalances balance row(s), $preNonZero of them non-zero — the opening adds to those, and any resulting gap fails the parity check");
        } else {
            note($INFO, 'production carries no inventory balances yet — the opening creates them');
        }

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
echo "\n-- verification (existing baseline + migration rows) --\n";
/** each table is owned by an identity the migration preserves: uuid for the library, id elsewhere */
foreach ($ORDER as $t) {
    if ($t === 'media_assets') {
        $col = 'uuid';
        $identity = array_values(array_unique($finalUuids));
    } else {
        $col = 'id';
        $identity = array_values(array_unique(array_map(fn($r) => $r['id'] ?? null, $DATA[$t])));
    }
    $identity = array_values(array_filter($identity, fn($v) => $v !== null && $v !== ''));

    if ($identity === []) {
        $owned = 0;
        $total = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    } else {
        $ph = implode(',', array_fill(0, count($identity), '?'));
        $owned = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t` WHERE `$col` IN ($ph)", $identity)->c;
        $total = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    }
    /* baseline = rows production owns that this migration did not bring */
    $baselineNow = $total - $owned;
    $expected = $baselineNow + count($identity);
    $RESULT['counts']["prod_$t"] = $total;
    $RESULT['counts']["baseline_$t"] = $baselineNow;
    $RESULT['counts']["owned_$t"] = $owned;

    $missing = count($identity) - $owned;
    if ($missing > 0) {
        fail($FAIL, "$t: $missing of " . count($identity) . " migration row(s) are not present on production");
    } elseif ($total < $expected) {
        fail($FAIL, "$t: count $total < baseline $baselineNow + " . count($identity) . " migrated row(s)");
    } elseif ($total > $expected) {
        warn($WARN, "$t: " . ($total - $expected) . " extra row(s) appeared outside the migration (baseline $baselineNow + " . count($identity) . ' migrated = ' . $expected . ', actual ' . $total . ')');
    }
    $flag = ($missing > 0 || $total < $expected) ? 'MISMATCH' : 'ok';
    echo sprintf("  %-24s baseline %3d + %-3d migrated  actual %3d  %s\n", $t, $baselineNow, count($identity), $total, $flag);
}

echo "\n  migrated products (id | sku | LX code | status | base | cost):\n";
$productIds = array_values(array_unique(array_map(fn($r) => (int) $r['id'], $DATA['products'])));
$shownProducts = 0;
foreach (DB::select('SELECT id, sku, slug, status, base_price_minor, cost_price_minor FROM products ORDER BY id') as $p) {
    if ($productIds !== [] && !in_array((int) $p->id, $productIds, true)) {
        continue;   // a production-owned product is not this migration's business
    }
    $lx = 'LX-' . (9999 + (int) $p->id);
    $want = null;
    foreach ($DATA['products'] as $r) {
        if ((int) $r['id'] === (int) $p->id) {
            $want = $r;
            break;
        }
    }
    if ($want !== null && ((int) $p->base_price_minor !== (int) $want['base_price_minor'] || (string) $p->sku !== (string) $want['sku'])) {
        fail($FAIL, 'product ' . $p->id . ' landed with different sku/price than the bundle (LX code integrity)');
    }
    $RESULT['products'][] = ['id' => (int) $p->id, 'sku' => $p->sku, 'lx' => $lx, 'status' => $p->status, 'base' => (int) $p->base_price_minor];
    echo sprintf("    #%-3s %-12s %-9s %-10s base=%-10s cost=%s\n", $p->id, $p->sku, $lx, $p->status, $p->base_price_minor, $p->cost_price_minor);
    $shownProducts++;
}
if ($shownProducts !== count($productIds)) {
    fail($FAIL, 'only ' . $shownProducts . ' of ' . count($productIds) . ' migrated product id(s) are readable — LX code mapping cannot be confirmed');
} else {
    echo '  LX codes derived from preserved ids: ' . ($productIds === [] ? 'n/a' : 'LX-' . (9999 + min($productIds)) . '…LX-' . (9999 + max($productIds))) . "\n";
}

echo "\n  stock:\n";
foreach (DB::select('SELECT sellable_type, sellable_id, on_hand_qty, reserved_qty FROM inventory_balances ORDER BY id') as $b) {
    echo sprintf("    %-8s#%-3s on_hand=%s reserved=%s\n", $b->sellable_type, $b->sellable_id, $b->on_hand_qty, $b->reserved_qty);
}

echo "\n  media on disk (final paths):\n";
$wantOnDisk = [];
foreach ($bundleSha as $rel => $sha) {
    $wantOnDisk[$pathMap[$rel] ?? $rel] = $sha;
}
$present = 0;
foreach ($wantOnDisk as $rel => $sha) {
    if (is_file("$publicRoot/$rel") && hash_file('sha256', "$publicRoot/$rel") === $sha) {
        $present++;
    } else {
        fail($FAIL, "media not verifiable on disk: $rel");
    }
}
echo '    ' . $present . '/' . count($wantOnDisk) . " files checksum-identical\n";

/* every planned asset must be registered exactly as planned (reuse never duplicates) */
$registered = 0;
foreach ($mediaPlan as $p) {
    $row = DB::selectOne('SELECT id, path FROM media_assets WHERE uuid = ?', [$p['finalUuid']]);
    if ($row === null || (int) $row->id !== (int) $p['finalId'] || (string) $row->path !== (string) $p['finalRel']) {
        fail($FAIL, 'media asset ' . $p['finalUuid'] . ' is not registered as the plan requires ('
            . ($row === null ? 'missing row' : "id {$row->id} path {$row->path}") . ", expected id {$p['finalId']} path {$p['finalRel']})");
    } else {
        $registered++;
    }
}
echo '    ' . $registered . '/' . count($mediaPlan) . " library row(s) registered as planned\n";

/* nothing production already owned may have changed */
$preserved = 0;
foreach ($prodMedia as $r) {
    $now = DB::selectOne('SELECT id, uuid, disk, path, preview_path, mime, bytes FROM media_assets WHERE id = ?', [(int) $r->id]);
    if ($now === null) {
        fail($FAIL, 'production media id ' . $r->id . ' (' . $r->uuid . ") disappeared during the run");
        continue;
    }
    foreach (['uuid', 'disk', 'path', 'preview_path', 'mime', 'bytes'] as $f) {
        if ((string) $now->$f !== (string) $r->$f) {
            fail($FAIL, "production media id {$r->id} had column $f changed by the run (" . $r->$f . ' → ' . $now->$f . ')');
        }
    }
    $preserved++;
}
echo "    $preserved "
    . ($STAGE === 'verify' ? 'library row(s) already registered here' : 'pre-existing production media row(s)')
    . " unchanged\n";

$fileIntact = 0;
foreach ($diskBefore as $rel => $sha) {
    if ($sha === null) {
        continue;   // nothing was there to preserve
    }
    $nowSha = $diskSha($rel);
    if ($nowSha === $sha) {
        $fileIntact++;
        continue;
    }
    fail($FAIL, $nowSha === null
        ? "a pre-existing production media file vanished during the run: $rel"
        : "a pre-existing production media file changed during the run: $rel");
}
echo '    ' . $fileIntact . '/' . count(array_filter($diskBefore)) . ' '
    . ($STAGE === 'verify' ? 'file(s) already registered here' : 'pre-existing production file(s)')
    . " byte-identical\n";

echo "\n  protected tables (written by no part of this migration):\n";
foreach ($protectedPre as $t => $pre) {
    $nowP = (int) DB::selectOne("SELECT COUNT(*) c FROM `$t`")->c;
    $delta = $nowP - $pre;
    $strict = in_array($t, $PROTECTED_STRICT, true);
    $RESULT['counts']["protected_post_$t"] = $nowP;
    if ($delta < 0 || ($delta > 0 && $strict)) {
        fail($FAIL, "$t changed during the run ($pre → $nowP) — this migration must never write it");
        $tag = 'CHANGED';
    } elseif ($delta > 0) {
        warn($WARN, "$t grew by $delta during the run ($pre → $nowP) — live storefront activity, not the migration");
        $tag = 'grew (live traffic)';
    } else {
        $tag = 'unchanged';
    }
    printf("    %-20s pre %4d  post %4d  %s\n", $t, $pre, $nowP, $tag);
}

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
