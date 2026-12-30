<?php require __DIR__.'/db.php';
$t = q($pdo,"SELECT TABLE_NAME n, TABLE_ROWS r FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME");
echo "== TABLES (approx rows) ==\n";
foreach($t as $x){ printf("%-40s %s\n",$x['n'],$x['r']); }
echo "\n== EXACT COUNTS ==\n";
foreach($t as $x){ $n=$x['n']; $c=q($pdo,"SELECT COUNT(*) c FROM `$n`")[0]['c']; if((int)$c>0) printf("%-40s %s\n",$n,$c); }
echo "\n== MIGRATIONS ==\n";
$m=q($pdo,"SELECT migration,batch FROM migrations ORDER BY id"); echo count($m)." applied\n";
file_put_contents(__DIR__.'/local_migrations.txt', implode("\n",array_column($m,'migration'))."\n");
