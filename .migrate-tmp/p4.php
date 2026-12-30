<?php

require __DIR__ . '/db.php';

$tables = [
    'brands', 'categories', 'category_translations', 'products', 'product_translations',
    'product_variants', 'product_images', 'promotions', 'promotion_targets',
    'promotion_benefits', 'promotion_translations', 'media_assets', 'warehouses',
    'price_lists', 'inventory_balances', 'users', 'roles', 'user_role',
];

foreach ($tables as $t) {
    echo "\n== {$t} ==\n";
    $idx = q($pdo, "SELECT INDEX_NAME n, NON_UNIQUE nu, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) cols FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? GROUP BY INDEX_NAME, NON_UNIQUE ORDER BY INDEX_NAME", [$t]);
    foreach ($idx as $i) printf("  %-30s %s (%s)\n", $i['n'], $i['nu'] ? 'non-unique' : 'UNIQUE', $i['cols']);
}

echo "\n== roles ==\n";
foreach (q($pdo, 'SELECT * FROM roles') as $r) echo '  ' . json_encode($r, JSON_UNESCAPED_UNICODE) . "\n";
echo "\n== users (safe fields) ==\n";
foreach (q($pdo, 'SELECT id, name, email, status, created_at FROM users') as $r) echo '  ' . json_encode($r, JSON_UNESCAPED_UNICODE) . "\n";
echo "\n== user_role ==\n";
foreach (q($pdo, 'SELECT * FROM user_role') as $r) echo '  ' . json_encode($r) . "\n";
