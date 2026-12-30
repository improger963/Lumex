<?php
// Runs on the VPS as the unprivileged user: proves the staged media bundle is intact
// so the driver's media gate cannot fail mid-apply.
$dir = __DIR__;
$m = json_decode((string) file_get_contents("$dir/bundle/media_manifest.json"), true);
if (!is_array($m) || $m === []) { fwrite(STDERR, "manifest unreadable\n"); exit(2); }
$ok = 0; $bad = [];
foreach ($m as $rel => $meta) {
    $f = "$dir/bundle/media/$rel";
    if (!is_file($f)) { $bad[] = "$rel: MISSING"; continue; }
    $h = hash_file('sha256', $f);
    if (!hash_equals($meta['sha256'], $h)) { $bad[] = "$rel: CHECKSUM ($h)"; continue; }
    if ((int) filesize($f) !== (int) $meta['bytes']) { $bad[] = "$rel: SIZE"; continue; }
    $ok++;
}
echo "staged media: $ok/" . count($m) . " verified ok, " . count($bad) . " bad\n";
foreach ($bad as $b) echo "  BAD $b\n";
echo "export.php present: " . (is_file("$dir/bundle/export.php") ? 'yes' : 'no') . "\n";
echo "migrations list present: " . (is_file("$dir/bundle/local_migrations.json") ? 'yes' : 'no') . "\n";
echo "driver present: " . (is_file("$dir/migrate_catalog.php") ? 'yes' : 'no') . "\n";
if (is_file("$dir/bundle/export.php")) {
    $d = require "$dir/bundle/export.php";
    $sum = [];
    foreach ($d as $t => $rows) { if (is_array($rows)) $sum[$t] = count($rows); }
    echo "bundle rows: " . json_encode($sum) . "\n";
    $local = json_decode((string) file_get_contents("$dir/bundle/local_migrations.json"), true);
    echo "bundle migrations: " . (is_array($local) ? count($local) : 'unreadable') . "\n";
    $exp = $d['inventory_expectation'] ?? [];
    echo "stock expectation rows: " . count($exp) . "\n";
    foreach ($exp as $e) echo "  " . json_encode($e) . "\n";
}
exit($bad === [] ? 0 : 1);
