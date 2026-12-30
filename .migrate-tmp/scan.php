<?php

require __DIR__ . '/db.php';

/* ------------------------------------------------------------------ */
/* 1. absolute localhost URL scan over every text column of the DB     */
/* ------------------------------------------------------------------ */
echo "== ABSOLUTE LOCAL URLs ==\n";
$tables = array_column(q($pdo, 'SELECT TABLE_NAME n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()'), 'n');
$hits = [];
foreach ($tables as $t) {
    $textCols = array_column(q($pdo, "SELECT COLUMN_NAME cn FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND DATA_TYPE IN ('varchar','text','mediumtext','longtext','json')", [$t]), 'cn');
    if ($textCols === []) {
        continue;
    }
    foreach ($textCols as $c) {
        $pk = (array_column(q($pdo, "SELECT COLUMN_NAME cn FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION LIMIT 1", [$t]), 'cn')[0]) ?? 'id';
        $rows = q($pdo, "SELECT `$pk` i, `$c` v FROM `$t` WHERE `$c` LIKE '%localhost%' OR `$c` LIKE '%127.0.0.1%' LIMIT 200");
        foreach ($rows as $r) {
            $hits[] = [$t, $c, $r['i'], mb_substr((string) $r['v'], 0, 120)];
        }
    }
}
foreach ($hits as $h) printf("  %s.%s #%s : %s\n", $h[0], $h[1], $h[2], $h[3]);
echo '  total hits: ' . count($hits) . "\n";

/* ------------------------------------------------------------------ */
/* 2. media files referenced by the real catalog                       */
/* ------------------------------------------------------------------ */
echo "\n== REFERENCED MEDIA ==\n";
$refs = [];

foreach (q($pdo, 'SELECT id, image FROM categories') as $r) {
    if (!empty($r['image'])) $refs['category#' . $r['id']] = $r['image'];
}
foreach (q($pdo, 'SELECT id, logo FROM brands') as $r) {
    if (!empty($r['logo'])) $refs['brand#' . $r['id']] = $r['logo'];
}
foreach (q($pdo, 'SELECT id, product_id, variant_id, path FROM product_images ORDER BY id') as $r) {
    $refs['product_image#' . $r['id']] = 'storage/' . $r['path'];
}
foreach (q($pdo, 'SELECT id, path, preview_path FROM media_assets ORDER BY id') as $r) {
    if (!empty($r['path'])) $refs['media#' . $r['id']] = 'storage/' . $r['path'];
    if (!empty($r['preview_path'])) $refs['media#' . $r['id'] . ':preview'] = 'storage/' . $r['preview_path'];
}

$root = rtrim(str_replace('\\', '/', realpath(__DIR__ . '/../server/storage/app')), '/') . '/public';
$present = $missing = [];
foreach ($refs as $label => $url) {
    $path = parse_url($url, PHP_URL_PATH) ?: $url;
    $rel = preg_replace('#^/?storage/#', '', $path);
    $abs = $root . '/' . $rel;
    if (is_file($abs)) {
        $present[$label] = ['rel' => $rel, 'abs' => $abs, 'sha' => sha256_file($abs), 'bytes' => filesize($abs)];
    } else {
        $missing[$label] = $url;
    }
}
echo '  referenced: ' . count($refs) . ' | resolved on disk: ' . count($present) . ' | missing: ' . count($missing) . "\n";
foreach ($missing as $l => $u) echo "  MISSING $l -> $u\n";

file_put_contents(__DIR__ . '/media_present.json', json_encode($present, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

/* distinct relative files */
$files = [];
foreach ($present as $p) $files[$p['rel']] = $p;
echo '  distinct files on disk: ' . count($files) . "\n";
foreach ($files as $rel => $p) printf("    %-64s %9d  %s\n", $rel, $p['bytes'], substr($p['sha'], 0, 12));

/* ------------------------------------------------------------------ */
/* 3. on-disk files NOT referenced by catalog (dev fixtures)           */
/* ------------------------------------------------------------------ */
echo "\n== ON-DISK FILES NOT REFERENCED BY CATALOG ==\n";
$all = [];
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
foreach ($it as $f) {
    if ($f->isFile() && basename($f->getPathname()) !== '.gitignore') {
        $all[ltrim(str_replace($root, '', $f->getPathname()), '/')] = true;
    }
}
echo "  files under storage/app/public: " . count($all) . "\n";
$orphans = array_diff(array_keys($all), array_keys($files));
echo '  unreferenced: ' . count($orphans) . "\n";
foreach ($orphans as $o) echo "    $o\n";

function sha256_file(string $p): string
{
    return hash_file('sha256', $p);
}
