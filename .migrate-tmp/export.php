<?php
/**
 * LUMEX catalog migration — local exporter.
 *
 * Reads the real local catalog out of the development MySQL and writes a
 * self-contained bundle:
 *   bundle/export.php          -> `return [...]` literal row data, prod URL origin
 *   bundle/media/<rel path>    -> the actual referenced media bytes
 *   bundle/media_manifest.json -> rel path -> {sha256, bytes, mime}
 *   bundle/report.txt          -> human-readable scope + exclusions
 *
 * Nothing is written to production from here; the driver on the VPS validates
 * first and only then applies.
 */

require __DIR__ . '/db.php';

const PROD_ORIGIN = 'https://lumex.am';
const LOCAL_ORIGIN = 'http://localhost:8000';

$bundle = __DIR__ . '/bundle';
@mkdir("$bundle/media", 0777, true);
foreach (glob("$bundle/*") ?: [] as $f) {
    if (is_file($f)) {
        unlink($f);
    }
}
exec('rm -rf ' . escapeshellarg("$bundle/media"));
@mkdir("$bundle/media", 0777, true);

/* token the VPS driver replaces with the production administrator user id */
$ACTOR = '@@PROD_ADMIN_ID@@';

$report = [];
$rowCount = fn(string $sql, array $a = []) => count(q($pdo, $sql, $a));

/** Full row fetch preserving column order; scalarises DateTime/raw bytes. */
function rows(PDO $pdo, string $sql, array $args = []): array
{
    $out = [];
    foreach (q($pdo, $sql, $args) as $r) {
        $clean = [];
        foreach ($r as $k => $v) {
            if (is_int($k)) {
                continue; // PDO default fetch duplicates numeric keys
            }
            $clean[$k] = $v;
        }
        $out[] = $clean;
    }
    return $out;
}

$export = [];
$mediaFiles = [];   // rel path => absolute source
$skipped = [];

/* ---------------------------------------------------------------- brands */
$export['brands'] = rows($pdo, 'SELECT * FROM brands ORDER BY id');
$report[] = 'brands: ' . count($export['brands']) . ' rows (logo column NULL in ' .
    count(array_filter($export['brands'], fn($b) => $b['logo'] === null)) . ' of them)';

/* -------------------------------------------------------------- categories */
$cats = rows($pdo, 'SELECT * FROM categories ORDER BY id');
foreach ($cats as $i => $c) {
    if (!empty($c['image'])) {
        $c['image'] = str_replace(LOCAL_ORIGIN, PROD_ORIGIN, $c['image']);
        $cats[$i] = $c;
        $rel = preg_replace('#^/?storage/#', '', parse_url($c['image'], PHP_URL_PATH));
        $mediaFiles[$rel] = true;
    }
}
$export['categories'] = $cats;
$report[] = 'categories: ' . count($cats) . ' rows (hierarchy via parent_id/depth)';

/* ---------------------------------------------------- category_translations */
$export['category_translations'] = rows($pdo, 'SELECT * FROM category_translations ORDER BY id');
$report[] = 'category_translations: ' . count($export['category_translations']) . ' rows';

/* ---------------------------------------------------------------- products */
$prods = rows($pdo, 'SELECT * FROM products ORDER BY id');
foreach ($prods as $i => $p) {
    $p['created_by'] = $ACTOR;
    $p['updated_by'] = $ACTOR;
    $prods[$i] = $p;
}
$export['products'] = $prods;
$report[] = 'products: ' . count($prods) . ' rows, ids kept as-is => ' .
    implode(', ', array_map(fn($p) => 'LX-' . (9999 + (int) $p['id']), $prods));

/* ---------------------------------------------------- product_translations */
$export['product_translations'] = rows($pdo, 'SELECT * FROM product_translations ORDER BY id');
$report[] = 'product_translations: ' . count($export['product_translations']) . ' rows';

/* -------------------------------------------------------- product_variants */
$export['product_variants'] = rows($pdo, 'SELECT * FROM product_variants ORDER BY id');
$report[] = 'product_variants: ' . count($export['product_variants']) . ' rows';

/* ---------------------------------------------------------- product_images */
$imgs = rows($pdo, 'SELECT * FROM product_images ORDER BY id');
foreach ($imgs as $r) {
    if (!empty($r['path'])) {
        $mediaFiles[$r['path']] = true;
    }
}
$export['product_images'] = $imgs;
$report[] = 'product_images: ' . count($imgs) . ' rows (gallery ordering preserved)';

/* ------------------------------------------------------------- promotions */
$promos = rows($pdo, 'SELECT * FROM promotions ORDER BY id');
foreach ($promos as $i => $p) {
    $p['created_by'] = $ACTOR;
    $p['updated_by'] = $ACTOR;
    $promos[$i] = $p;
}
$export['promotions'] = $promos;
$report[] = 'promotions: ' . count($promos) . ' rows (' .
    implode(', ', array_map(fn($p) => "#{$p['id']} {$p['status']}", $promos)) . ')';

foreach (['promotion_targets', 'promotion_benefits', 'promotion_translations'] as $t) {
    $export[$t] = rows($pdo, "SELECT * FROM `$t` ORDER BY id");
    $report[] = "$t: " . count($export[$t]) . ' rows';
}

/* ------------------------------------------- media_assets (referenced only) */
$paths = [];
foreach ($cats as $c) {
    if (!empty($c['image'])) {
        $paths[] = preg_replace('#^/?storage/#', '', parse_url($c['image'], PHP_URL_PATH));
    }
}
$ma = [];
foreach ($paths as $rel) {
    foreach (rows($pdo, 'SELECT * FROM media_assets WHERE disk = ? AND path = ? ORDER BY id', ['public', $rel]) as $r) {
        $ma[$r['id']] = $r;
    }
}
$ma = array_values($ma);
foreach ($ma as $i => $r) {
    $r['uploaded_by'] = '@@PROD_ADMIN_NAME@@';
    $r['uploaded_by_id'] = $ACTOR;
    $ma[$i] = $r;
}
$export['media_assets'] = $ma;
$report[] = 'media_assets: ' . count($ma) . ' rows (only assets referenced by categories.image)';

/* ------------------------------------------------------ empty-by-definition */
$zeroTables = [
    'attribute_definitions', 'attribute_translations', 'attribute_options',
    'attribute_option_translations', 'category_attribute', 'product_attribute_values',
    'product_relations', 'brand_translations', 'price_list_items', 'volume_price_tiers',
    'coupons', 'coupon_targets', 'product_reviews', 'back_in_stock_subscriptions',
    'product_imports', 'price_history', 'inventory_reservations',
];
$empty = [];
$nonEmpty = [];
foreach ($zeroTables as $t) {
    if ($rowCount("SELECT 1 FROM `$t` LIMIT 1") === 0) {
        $empty[] = $t;
    } else {
        $nonEmpty[] = $t;
    }
}
$report[] = 'verified-empty catalog dependency tables (nothing to migrate): ' . implode(', ', $empty);
if ($nonEmpty !== []) {
    $report[] = '!! UNEXPECTED DATA in dependency tables: ' . implode(', ', $nonEmpty);
}

/* -------------------------------------------------- media files + checksums */
$src = rtrim(str_replace('\\', '/', realpath(__DIR__ . '/../server/storage/app')), '/') . '/public/';
$manifest = [];
$missing = [];
foreach (array_keys($mediaFiles) as $rel) {
    $abs = $src . $rel;
    if (!is_file($abs)) {
        $missing[] = $rel;
        continue;
    }
    $dst = "$bundle/media/$rel";
    @mkdir(dirname($dst), 0777, true);
    copy($abs, $dst);
    $manifest[$rel] = [
        'sha256' => hash_file('sha256', $abs),
        'bytes' => filesize($abs),
        'mime' => (new finfo(FILEINFO_MIME_TYPE))->file($abs),
    ];
}
$report[] = 'media files staged: ' . count($manifest) . ' (' .
    array_sum(array_column($manifest, 'bytes')) . ' bytes)';
if ($missing !== []) {
    $report[] = '!! MISSING MEDIA: ' . implode(', ', $missing);
}

/* ------------------------------------------------------ stock expectations */
$bal = rows($pdo, 'SELECT * FROM inventory_balances ORDER BY id');
$stock = [];
foreach ($bal as $b) {
    $stock[] = [
        'sellable_type' => $b['sellable_type'], 'sellable_id' => (int) $b['sellable_id'],
        'product_id' => (int) $b['product_id'], 'variant_id' => $b['variant_id'] === null ? null : (int) $b['variant_id'],
        'on_hand_qty' => $b['on_hand_qty'], 'reserved_qty' => $b['reserved_qty'],
        'min_stock_qty' => $b['min_stock_qty'], 'max_stock_qty' => $b['max_stock_qty'],
        'reorder_qty' => $b['reorder_qty'], 'avg_cost_minor' => $b['avg_cost_minor'],
        'warehouse_code' => 'LUMEX-STOCK',
    ];
}
$export['inventory_expectation'] = $stock;
$reservedNonZero = array_filter($stock, fn($s) => (float) $s['reserved_qty'] != 0.0);
$report[] = 'inventory_expectation: ' . count($stock) . ' sellables; reserved_qty non-zero: ' . count($reservedNonZero);

file_put_contents("$bundle/export.php", "<?php\n// generated " . date('c') . " from local lumex DB — do not hand-edit\nreturn " .
    var_export_short($export) . ";\n");
file_put_contents("$bundle/media_manifest.json", json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");

/* var_export on large arrays is fine; helper kept for readability */
function var_export_short(array $a): string
{
    return var_export($a, true);
}

file_put_contents(__DIR__ . '/report.txt', implode("\n", $report) . "\n");
echo implode("\n", $report) . "\n";
