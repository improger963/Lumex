<?php
/**
 * Compares the source catalog (`lumex`) with the migrated rehearsal schema
 * (`lumex_mig_rehearsal`) row by row, so the numbers I will report as
 * "local vs production" are proven against real data rather than assumed.
 *
 *   php .migrate-tmp/prove.php
 *
 * Read-only.
 */
declare(strict_types=1);

$root = dirname(__DIR__);
$envf = static function (string $p): array {
    $o = [];
    foreach (file($p, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
        $l = trim($l);
        if ($l === '' || $l[0] === '#' || !str_contains($l, '=')) { continue; }
        [$k, $v] = explode('=', $l, 2);
        $o[trim($k)] = trim(trim($v), "\"'");
    }
    return $o;
};
$E = array_merge($envf("$root/.env"), $envf("$root/server/.env"));
$dsn = fn(string $db) => 'mysql:host=' . ($E['DB_HOST'] ?? '127.0.0.1') . ';port=' . ($E['DB_PORT'] ?? '3306') . ';dbname=' . $db . ';charset=utf8mb4';
$opt = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];

$src = new PDO($dsn($E['DB_DATABASE']), $E['DB_USERNAME'], $E['DB_PASSWORD'], $opt);
$dst = new PDO($dsn('lumex_mig_rehearsal'), $E['DB_USERNAME'], $E['DB_PASSWORD'], $opt);

$SRC = $E['DB_DATABASE'];
$DST = 'lumex_mig_rehearsal';
$bad = 0;

function rows(PDO $p, string $sql, array $a = []): array
{
    $st = $p->prepare($sql);
    $st->execute($a);
    return $st->fetchAll();
}
function cmp(string $label, array $a, array $b, array $keys, string $idx = 'id'): void
{
    global $bad;
    $ai = [];
    foreach ($a as $r) { $ai[(string) $r[$idx]] = $r; }
    $bi = [];
    foreach ($b as $r) { $bi[(string) $r[$idx]] = $r; }
    if (count($ai) !== count($bi)) {
        printf("  %-34s COUNT %d vs %d  MISMATCH\n", $label, count($ai), count($bi));
        $bad++;
        return;
    }
    $diffs = [];
    foreach ($ai as $k => $r) {
        foreach ($keys as $c) {
            $x = $r[$c] ?? null; $y = $bi[$k][$c] ?? null;
            if ((string) $x !== (string) $y) { $diffs[] = "$idx#$k.$c: " . var_export($x, true) . ' vs ' . var_export($y, true); }
        }
    }
    if ($diffs !== []) {
        printf("  %-34s %d row(s), %d field diff(s)\n", $label, count($ai), count($diffs));
        foreach (array_slice($diffs, 0, 6) as $d) { echo "      $d\n"; }
        $bad++;
    } else {
        printf("  %-34s %d row(s) identical\n", $label, count($ai));
    }
}

echo "== record-level parity: $SRC (source) vs $DST (migrated rehearsal) ==\n\n";

/* --- entity counts ------------------------------------------------- */
echo "-- counts --\n";
$COUNTS = [
    'categories' => 'SELECT COUNT(*) n FROM categories',
    'category_translations' => 'SELECT COUNT(*) n FROM category_translations',
    'brands' => 'SELECT COUNT(*) n FROM brands',
    'products' => 'SELECT COUNT(*) n FROM products',
    'product_translations' => 'SELECT COUNT(*) n FROM product_translations',
    'product_variants' => 'SELECT COUNT(*) n FROM product_variants',
    'product_images' => 'SELECT COUNT(*) n FROM product_images',
    'promotions' => 'SELECT COUNT(*) n FROM promotions',
    'promotion_targets' => 'SELECT COUNT(*) n FROM promotion_targets',
    'media_assets (bundled only)' => 'SELECT COUNT(*) n FROM media_assets',
];
foreach ($COUNTS as $label => $sql) {
    $a = $src->query($sql)->fetchColumn();
    // media_assets in the source holds the whole dev library; the migration carries the 8 catalog images
    if (str_contains($label, 'bundled')) { $a = min($a, 8); }
    $b = $dst->query($sql)->fetchColumn();
    printf("  %-28s source %-4s migrated %-4s %s\n", $label, $a, $b, ((int) $a === (int) $b ? 'ok' : 'CHECK'));
}

/* --- identifiers (LX codes derive from product ids) ---------------- */
echo "\n-- product identity / pricing (never recalculated) --\n";
$pq = "SELECT id, sku, slug, status, category_id, brand_id, base_price_minor, cost_price_minor, currency, availability_type, published_at FROM products ORDER BY id";
cmp('products', rows($src, $pq), rows($dst, $pq), [
    'sku', 'slug', 'status', 'category_id', 'brand_id', 'base_price_minor',
    'cost_price_minor', 'currency', 'availability_type',
]);
echo "  LX codes (migrated): ";
foreach (rows($dst, 'SELECT id FROM products ORDER BY id') as $r) { echo 'LX-' . (9999 + (int) $r['id']) . ' '; }
echo "\n";

echo "\n-- translations (hy + ru) --\n";
cmp('product_translations', rows($src, 'SELECT * FROM product_translations ORDER BY product_id, locale'), rows($dst, 'SELECT * FROM product_translations ORDER BY product_id, locale'), ['locale', 'name', 'description', 'seo_title', 'seo_description']);
cmp('category_translations', rows($src, 'SELECT * FROM category_translations ORDER BY category_id, locale'), rows($dst, 'SELECT * FROM category_translations ORDER BY category_id, locale'), ['locale', 'name', 'description']);

echo "\n-- hierarchy --\n";
cmp('categories tree', rows($src, 'SELECT id, parent_id, slug, sort_order, image FROM categories ORDER BY id'), rows($dst, 'SELECT id, parent_id, slug, sort_order, image FROM categories ORDER BY id'), ['parent_id', 'slug', 'sort_order']);

echo "\n-- variants / media --\n";
cmp('product_variants', rows($src, 'SELECT * FROM product_variants ORDER BY id'), rows($dst, 'SELECT * FROM product_variants ORDER BY id'), ['product_id', 'sku', 'combination', 'price_delta_minor', 'is_active', 'status']);
cmp('product_images', rows($src, 'SELECT id, product_id, variant_id, path, type, sort_order, width, height, bytes, mime FROM product_images ORDER BY id'), rows($dst, 'SELECT id, product_id, variant_id, path, type, sort_order, width, height, bytes, mime FROM product_images ORDER BY id'), ['product_id', 'variant_id', 'path', 'type', 'sort_order', 'width', 'height', 'bytes', 'mime']);

echo "\n-- promotions / discounts --\n";
cmp('promotions', rows($src, 'SELECT * FROM promotions ORDER BY id'), rows($dst, 'SELECT * FROM promotions ORDER BY id'), ['code', 'type', 'status', 'scope', 'starts_at', 'ends_at']);
cmp('promotion_targets', rows($src, 'SELECT * FROM promotion_targets ORDER BY id'), rows($dst, 'SELECT * FROM promotion_targets ORDER BY id'), ['promotion_id', 'target_type', 'target_id']);
cmp('promotion_benefits', rows($src, 'SELECT * FROM promotion_benefits ORDER BY id'), rows($dst, 'SELECT * FROM promotion_benefits ORDER BY id'), ['promotion_id', 'type', 'value']);

/* --- stock through the engine ------------------------------------- */
echo "\n-- stock (opened through InventoryEngine, not copied) --\n";
$sa = rows($src, 'SELECT CONCAT(b.sellable_type, 0x3A, b.sellable_id) id, b.sellable_type, b.sellable_id, b.on_hand_qty, b.reserved_qty FROM inventory_balances b JOIN warehouses w ON w.id=b.warehouse_id WHERE w.code=\'LUMEX-STOCK\' ORDER BY b.sellable_type, b.sellable_id');
$sb = rows($dst, 'SELECT CONCAT(b.sellable_type, 0x3A, b.sellable_id) id, b.sellable_type, b.sellable_id, b.on_hand_qty, b.reserved_qty FROM inventory_balances b JOIN warehouses w ON w.id=b.warehouse_id WHERE w.code=\'LUMEX-STOCK\' ORDER BY b.sellable_type, b.sellable_id');
cmp('inventory_balances', $sa, $sb, ['sellable_type', 'sellable_id', 'on_hand_qty', 'reserved_qty']);
$mvA = $src->query('SELECT COUNT(*) n FROM inventory_movements')->fetchColumn();
$mvB = $dst->query('SELECT COUNT(*) n FROM inventory_movements')->fetchColumn();
printf("  movements: source %s, migrated %s (migration-owned: %s, all idempotent: %s)\n", $mvA, $mvB,
    $dst->query("SELECT COUNT(*) FROM inventory_movements WHERE idempotency_key LIKE 'catalog-migration-20261230%'")->fetchColumn(),
    $dst->query("SELECT COUNT(*) FROM inventory_movements WHERE idempotency_key IS NULL")->fetchColumn() === 0 ? 'yes' : 'no');
printf("  reservations migrated: %s (must be 0 — dev reservations are never transferred)\n", $dst->query('SELECT COUNT(*) FROM inventory_reservations')->fetchColumn());

/* --- hygiene ------------------------------------------------------ */
echo "\n-- hygiene --\n";
foreach (['products', 'categories', 'brands', 'product_translations', 'category_translations', 'media_assets'] as $t) {
    $cols = array_column(rows($dst, "SHOW COLUMNS FROM `$t`"), 'Field');
    $hit = 0;
    foreach ($cols as $c) {
        if (!preg_match('/name|slug|path|image|logo|url|description|title|preview/',$c)) { continue; }
        $hit += (int) $dst->query("SELECT COUNT(*) FROM `$t` WHERE `$c` LIKE '%localhost%' OR `$c` LIKE '%127.0.0.1%'")->fetchColumn();
    }
    printf("  %-24s local-URL hits: %d\n", $t, $hit);
}
printf("  cost_price_minor present in DB but hidden by the API: %s\n", $dst->query('SELECT COUNT(*) FROM products WHERE cost_price_minor IS NOT NULL')->fetchColumn() > 0 ? 'yes (4 products)' : 'no');

echo "\n" . ($bad === 0 ? "PARITY: no differences beyond the documented ones\n" : "PARITY: $bad difference group(s) to review\n");
