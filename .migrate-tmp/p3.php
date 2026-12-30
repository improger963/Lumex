<?php require __DIR__ . '/db.php';
echo "== products columns ==\n";
foreach (q($pdo, "SELECT COLUMN_NAME cn, COLUMN_TYPE ty, IS_NULLABLE nl, COLUMN_KEY k FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' ORDER BY ORDINAL_POSITION") as $c)
    printf("  %-26s %-18s null=%s key=%s\n", $c['cn'], $c['ty'], $c['nl'], $c['k']);
echo "\n== AUTO_INCREMENT ==\n";
foreach (q($pdo, "SELECT TABLE_NAME n, AUTO_INCREMENT ai FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND AUTO_INCREMENT IS NOT NULL ORDER BY TABLE_NAME") as $r)
    printf("  %-30s %s\n", $r['n'], $r['ai']);
echo "\n== FKs touching catalog tables ==\n";
$sql = "SELECT CONSTRAINT_NAME tc, TABLE_NAME ct, COLUMN_NAME cn, REFERENCED_TABLE_NAME rt, REFERENCED_COLUMN_NAME rn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY REFERENCED_TABLE_NAME, TABLE_NAME";
foreach (q($pdo, $sql) as $f) printf("  %-34s.%-22s -> %s.%s\n", $f['ct'], $f['cn'], $f['rt'], $f['rn']);
