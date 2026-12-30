<?php require __DIR__ . '/db.php';

$tables = [
    'categories', 'category_translations', 'brands', 'product_variants',
    'product_images', 'media_assets', 'promotions', 'promotion_targets',
    'promotion_benefits', 'promotion_translations', 'price_lists',
    'inventory_balances', 'inventory_adjustments', 'inventory_movements',
    'warehouses', 'product_translations', 'store_settings',
];

foreach ($tables as $t) {
    echo "\n===== {$t} =====\n";
    $cols = array_column(
        q($pdo, "SELECT COLUMN_NAME AS cn FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", [$t]),
        'cn'
    );
    echo 'cols: ' . implode(', ', $cols) . "\n";
    foreach (q($pdo, "SELECT * FROM `$t` ORDER BY id LIMIT 80") as $r) {
        $o = [];
        foreach ($r as $k => $v) {
            if ($v === null || $v === '') {
                continue;
            }
            if (is_string($v) && mb_strlen($v) > 110) {
                $v = mb_substr($v, 0, 110) . '…[' . mb_strlen($v) . ']';
            }
            $o[] = "$k=$v";
        }
        echo '  ' . implode(' | ', $o) . "\n";
    }
}
