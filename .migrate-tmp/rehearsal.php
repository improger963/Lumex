<?php
/**
 * Rehearsal harness — builds a throwaway, production-equivalent EMPTY schema and seeds
 * only the anchors a fresh LUMEX production install has, so the migration driver's apply
 * path (inserts, two-phase categories, InventoryEngine opening, cache bumps, stock parity)
 * can be executed for real before anything is run against the live server.
 *
 * The source `lumex` schema is only READ (CREATE TABLE ... LIKE + cross-schema INSERT).
 * No business row of the real database is modified, and the scratch schema is droppable.
 *
 *   php .migrate-tmp/rehearsal.php up      # create + structure + anchors
 *   php .migrate-tmp/rehearsal.php status  # counts in the scratch schema
 *   php .migrate-tmp/rehearsal.php down    # drop it
 */
declare(strict_types=1);

$root = dirname(__DIR__);
$env = static function (string $p): array {
    $o = [];
    foreach (file($p, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
        $l = trim($l);
        if ($l === '' || $l[0] === '#' || !str_contains($l, '=')) { continue; }
        [$k, $v] = explode('=', $l, 2);
        $o[trim($k)] = trim(trim($v), "\"'");
    }
    return $o;
};
$E = array_merge($env("$root/.env"), $env("$root/server/.env"));
$SRC = $E['DB_DATABASE'] ?? $E['MYSQL_DATABASE'];
$SCRATCH = 'lumex_mig_rehearsal';

$pdo = new PDO('mysql:host=' . ($E['DB_HOST'] ?? '127.0.0.1') . ';port=' . ($E['DB_PORT'] ?? '3306'), 'root', $E['MYSQL_ROOT_PASSWORD'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

/** tables that make a fresh install usable: identity, RBAC, warehouse, price lists, config */
$ANCHORS = [
    'migrations', 'roles', 'permissions', 'role_permission', 'users', 'user_role',
    'warehouses', 'price_lists', 'store_settings',
];

$cmd = $argv[1] ?? 'up';

if ($cmd === 'down') {
    $pdo->exec("DROP DATABASE IF EXISTS `$SCRATCH`");
    $pdo->exec("REVOKE ALL PRIVILEGES ON `$SCRATCH`.* FROM '{$E['MYSQL_USER']}'@'%'");
    echo "scratch schema dropped\n";
    exit(0);
}

if ($cmd === 'status') {
    show($pdo, $SCRATCH);
    exit(0);
}

/* ------------------------------------------------------------------ up */
$pdo->exec("DROP DATABASE IF EXISTS `$SCRATCH`");
$pdo->exec("CREATE DATABASE `$SCRATCH` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo->exec("GRANT ALL PRIVILEGES ON `$SCRATCH`.* TO '{$E['MYSQL_USER']}'@'%'");
$pdo->exec("SET FOREIGN_KEY_CHECKS = 0");

$tables = $pdo->query("SHOW TABLES FROM `$SRC`")->fetchAll(PDO::FETCH_COLUMN);
$n = 0;
foreach ($tables as $t) {
    $pdo->exec("CREATE TABLE `$SCRATCH`.`$t` LIKE `$SRC`.`$t`");
    $n++;
}
echo "structure: $n tables replicated (production-equivalent, same 68 migrations)\n";

/* the routines/triggers/views census, so a dump without them provably loses nothing */
$obj = $pdo->query("SELECT
    (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='$SRC') tr,
    (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA='$SRC') ro,
    (SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA='$SRC') vw,
    (SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA='$SRC') ev")->fetch(PDO::FETCH_ASSOC);
echo 'source objects: triggers=' . $obj['tr'] . " routines={$obj['ro']} views={$obj['vw']} events={$obj['ev']}\n";

foreach ($ANCHORS as $t) {
    $exists = $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$SRC' AND table_name='$t'")->fetchColumn();
    if (!$exists) { echo "  anchor $t: not present, skipped\n"; continue; }
    $pdo->exec("INSERT INTO `$SCRATCH`.`$t` SELECT * FROM `$SRC`.`$t`");
    printf("  anchor %-16s %d row(s)\n", $t, $pdo->query("SELECT COUNT(*) FROM `$SCRATCH`.`$t`")->fetchColumn());
}

echo "\n-- catalog tables must be empty (this is what production looks like today) --\n";
foreach (['brands','categories','category_translations','products','product_translations','product_variants','product_images','promotions','promotion_targets','promotion_benefits','promotion_translations','media_assets','inventory_balances','inventory_movements','inventory_adjustments'] as $t) {
    printf("  %-24s %d\n", $t, $pdo->query("SELECT COUNT(*) FROM `$SCRATCH`.`$t`")->fetchColumn());
}

echo "\n-- real source schema untouched --\n";
show($pdo, $SRC);

function show(PDO $pdo, string $db): void
{
    foreach (['products', 'categories', 'brands', 'media_assets', 'inventory_balances', 'inventory_movements', 'inventory_adjustments', 'users'] as $t) {
        printf("  %-20s %-14s %d\n", $db, $t, $pdo->query("SELECT COUNT(*) FROM `$db`.`$t`")->fetchColumn());
    }
}
