<?php
/**
 * Simulates the production media state inside the throwaway rehearsal schema:
 * seven production-owned media_assets rows (the same shape the live library has today),
 * their files on the isolated public disk, two content records that address the library
 * by uuid/path, and one gallery file that production already holds with different bytes.
 *
 * Every collision the additive merge must survive is represented here:
 *   P45  same uuid + same path + identical bytes      → must be reused, nothing written
 *   P46  same uuid + same path + bytes missing on disk → file restored, row untouched
 *   P1   unrelated hero asset                          → untouched
 *   P2   same path as a bundled asset, foreign uuid   → the bundled asset is re-pathed
 *   P3   same uuid as a bundled asset, other path     → the bundled asset gets a new uuid
 *   P4   same uuid + path, different bytes            → new uuid AND new path
 *   P5   unrelated banner                             → untouched
 *   P8   unrelated asset squatting a bundled numeric id → the row is inserted under a free id
 *
 *   php simulate-prod.php            # build the state + write baseline.json
 *   php simulate-prod.php plain      # only unrelated assets (the likely live case)
 *   php simulate-prod.php check      # prove nothing production owned was replaced
 */
declare(strict_types=1);

use Illuminate\Support\Str;

if (! function_exists('uuidv4')) {
    /** standalone uuid4, so the harness needs no composer autoloader */
    function uuidv4(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }
}

$HERE = __DIR__;
$BUNDLE = dirname(__DIR__) . '/bundle';
$STORAGE = "$HERE/laravel/storage/app/public";
$SCRATCH = 'lumex_mig_rehearsal';

$root = dirname(__DIR__, 2);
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
$pdo = new PDO('mysql:host=127.0.0.1:3306;dbname=' . $SCRATCH, 'root', $E['MYSQL_ROOT_PASSWORD'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

$DATA = require "$BUNDLE/export.php";
$byId = [];
foreach ($DATA['media_assets'] as $r) {
    $byId[(int) $r['id']] = $r;
}
$BASE = "$HERE/prod-baseline.json";

if (($argv[1] ?? 'build') === 'check') {
    /* nothing production owned may have been replaced: rows, files and CMS content */
    $base = json_decode((string) file_get_contents($BASE), true);
    $bad = 0;
    foreach ($base['media'] as $m) {
        $now = $pdo->query('SELECT * FROM media_assets WHERE id = ' . (int) $m['id'])->fetch(PDO::FETCH_ASSOC);
        if ($now === false) {
            echo "  LOST   media row id {$m['id']} ({$m['uuid']})\n";
            $bad++;
            continue;
        }
        /* the baseline holds the full stored row, so any driver write would show up here */
        foreach (array_diff(array_keys($m), ['file_sha256']) as $f) {
            if (! array_key_exists($f, $now) || (string) $now[$f] !== (string) $m[$f]) {
                echo "  MOVED  media id {$m['id']} column $f: {$m[$f]} → {$now[$f]}\n";
                $bad++;
            }
        }
        $f = "$STORAGE/{$m['path']}";
        $nowSha = is_file($f) ? hash_file('sha256', $f) : null;
        if ($m['file_sha256'] !== null && $nowSha !== $m['file_sha256']) {
            echo "  WROTE  production file replaced or removed: {$m['path']}\n";
            $bad++;
        }
        if ($m['file_sha256'] === null && $nowSha !== null) {
            echo "  ok     restored missing bytes at {$m['path']} (file-only, row untouched)\n";
        }
    }
    foreach ($base['content_records'] as $c) {
        $now = $pdo->query('SELECT data FROM content_records WHERE id = ' . (int) $c['id'])->fetch(PDO::FETCH_COLUMN);
        if ((string) $now !== (string) $c['data']) {
            echo "  MOVED  content record {$c['id']} data changed\n";
            $bad++;
        }
    }
    foreach ($base['extra_files'] as $rel => $sha) {
        if (hash_file('sha256', "$STORAGE/$rel") !== $sha) {
            echo "  WROTE  pre-existing file changed: $rel\n";
            $bad++;
        }
    }
    $n = (int) $pdo->query('SELECT COUNT(*) FROM media_assets')->fetchColumn();
    echo $bad === 0
        ? "PRODUCTION MEDIA PRESERVED: {$base['media_count']} owned row(s) intact, library now $n row(s)\n"
        : "PRODUCTION MEDIA DAMAGED: $bad problem(s)\n";
    exit($bad === 0 ? 0 : 1);
}

/* ---------------------------------------------------------------- build */
@mkdir("$STORAGE/media/heroes", 0775, true);
@mkdir("$STORAGE/media/pages", 0775, true);
@mkdir("$STORAGE/media/banners", 0775, true);
@mkdir("$STORAGE/media/categories", 0775, true);
@mkdir("$STORAGE/products/1", 0775, true);
@mkdir("$STORAGE/products/9", 0775, true);

$fake = static fn (string $tag): string => str_repeat('LUMEX-PROD-' . $tag . '-', 400);

$rows = [];
$PLAIN = ($argv[1] ?? 'build') === 'plain';
if (!$PLAIN) {
/* P45 — the identical asset is already in the production library */
$b45 = $byId[45];
file_put_contents("$STORAGE/{$b45['path']}", (string) file_get_contents("$BUNDLE/media/{$b45['path']}"));
$rows[] = ['id' => 45, 'uuid' => $b45['uuid'], 'path' => $b45['path'], 'filename' => $b45['filename'],
    'mime' => $b45['mime'], 'bytes' => $b45['bytes'], 'folder' => 'categories'];

/* P46 — row present, bytes missing from the disk */
$b46 = $byId[46];
$rows[] = ['id' => 46, 'uuid' => $b46['uuid'], 'path' => $b46['path'], 'filename' => $b46['filename'],
    'mime' => $b46['mime'], 'bytes' => $b46['bytes'], 'folder' => 'categories'];
}

/* P1 — an unrelated hero asset */
$rows[] = ['id' => 1, 'uuid' => '11111111-1111-4111-8111-111111111111', 'path' => 'media/heroes/hero-tools-desktop-1600.webp',
    'filename' => 'hero-tools-desktop-1600.webp', 'mime' => 'image/webp', 'bytes' => strlen($fake('hero')), 'folder' => 'heroes'];

if (!$PLAIN) {
/* P2 — owns a path the bundle also wants, but it is a different asset */
$b49 = $byId[49];
$rows[] = ['id' => 2, 'uuid' => '22222222-2222-4222-8222-222222222222', 'path' => $b49['path'],
    'filename' => 'reused-slug.png', 'mime' => 'image/png', 'bytes' => strlen($fake('pathowner')), 'folder' => 'categories'];

/* P3 — owns a uuid the bundle also wants, stored under another path */
$b50 = $byId[50];
$rows[] = ['id' => 3, 'uuid' => $b50['uuid'], 'path' => 'media/pages/legacy-page-art.png',
    'filename' => 'legacy-page-art.png', 'mime' => 'image/png', 'bytes' => strlen($fake('uuidowner')), 'folder' => 'pages'];

/* P4 — same uuid AND same path as a bundled asset, but different bytes */
$b51 = $byId[51];
$rows[] = ['id' => 4, 'uuid' => $b51['uuid'], 'path' => $b51['path'], 'filename' => $b51['filename'],
    'mime' => 'image/png', 'bytes' => strlen($fake('different')), 'folder' => 'categories'];
}

/* P5 — an unrelated banner */
$rows[] = ['id' => 5, 'uuid' => '55555555-5555-4555-8555-555555555555', 'path' => 'media/banners/spring-promo.webp',
    'filename' => 'spring-promo.webp', 'mime' => 'image/webp', 'bytes' => strlen($fake('banner')), 'folder' => 'banners'];

/* P8 — occupies the numeric id a bundled row wants, with unrelated content */
if (!$PLAIN) {
$rows[] = ['id' => 48, 'uuid' => '88888888-8888-4888-8888-888888888888', 'path' => 'media/banners/summer-sale.webp',
    'filename' => 'summer-sale.webp', 'mime' => 'image/webp', 'bytes' => strlen($fake('summer')), 'folder' => 'banners'];
}

$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
$pdo->exec('DELETE FROM media_assets');
$ins = $pdo->prepare("INSERT INTO media_assets (id, uuid, disk, path, preview_path, filename, mime, bytes, width, height,
        alt, folder, visibility, version, uploaded_by, uploaded_by_id, created_at, updated_at)
        VALUES (?, ?, 'public', ?, NULL, ?, ?, ?, 600, 450, '{\"hy\":\"\",\"ru\":\"\"}', ?, 'public', 1, 'system', 1,
        '2026-12-28 09:00:00', '2026-12-28 09:00:00')");

$baseline = ['media' => [], 'media_count' => count($rows), 'content_records' => [], 'extra_files' => []];
foreach ($rows as $r) {
    $ins->execute([$r['id'], $r['uuid'], $r['path'], $r['filename'], $r['mime'], $r['bytes'], $r['folder']]);
    $stored = $pdo->query('SELECT * FROM media_assets WHERE id = ' . (int) $r['id'])->fetch(PDO::FETCH_ASSOC);
    $diskPath = "$STORAGE/{$r['path']}";
    if ($r['id'] === 45) {
        /* identical bytes: nothing to fake */
    } elseif ($r['id'] === 46) {
        @unlink($diskPath);                      // the row exists, the bytes are gone
    } elseif (!is_file($diskPath)) {
        file_put_contents($diskPath, $fake('prod-' . $r['id']));
    }
    $baseline['media'][] = $stored + ['file_sha256' => is_file($diskPath) ? hash_file('sha256', $diskPath) : null];
}

/* a gallery file production already holds with different bytes */
$gallery = 'products/1/b4d84d3f-46b6-4b87-a6d3-0157474224a4.jpg';
if ($PLAIN) {
    $gallery = 'products/9/unrelated-legacy-shot.jpg';   // production keeps a file the bundle never asks for
}
file_put_contents("$STORAGE/$gallery", $fake('gallery'));
$baseline['extra_files'][$gallery] = hash_file('sha256', "$STORAGE/$gallery");

/* CMS content that addresses the library the way the application does: by uuid, plus one URL */
$pdo->exec('DELETE FROM content_records');
$cms = $PLAIN
    ? [
        ['key' => 'home', 'kind' => 'singleton', 'data' => json_encode([
            'heroMediaId' => '11111111-1111-4111-8111-111111111111',
            'blocks' => [['url' => 'https://lumex.am/storage/' . $gallery]],
        ], JSON_UNESCAPED_SLASHES)],
        ['key' => 'site-info', 'kind' => 'singleton', 'data' => json_encode([
            'logoUrl' => 'https://lumex.am/storage/media/banners/spring-promo.webp',
            'legacyMediaId' => '55555555-5555-4555-8555-555555555555',
        ], JSON_UNESCAPED_SLASHES)],
    ]
    : [
        ['key' => 'home', 'kind' => 'singleton', 'data' => json_encode([
            'heroMediaId' => $byId[45]['uuid'],
            'bannerMediaId' => '11111111-1111-4111-8111-111111111111',
            'blocks' => [['imageMediaId' => $b51['uuid'], 'url' => 'https://lumex.am/storage/' . $b49['path']]],
        ], JSON_UNESCAPED_SLASHES)],
        ['key' => 'site-info', 'kind' => 'singleton', 'data' => json_encode([
            'logoUrl' => 'https://lumex.am/storage/media/banners/spring-promo.webp',
            'legacyMediaId' => '55555555-5555-4555-8555-555555555555',
        ], JSON_UNESCAPED_SLASHES)],
    ];
$q = $pdo->prepare("INSERT INTO content_records (uuid, `key`, kind, status, slug, data, history, version, updated_by,
        created_at, updated_at) VALUES (?, ?, ?, 'published', NULL, ?, '[]', 1, 'system', '2026-12-28 09:00:00', '2026-12-28 09:00:00')");
foreach ($cms as $c) {
    $q->execute([uuidv4(), $c['key'], $c['kind'], $c['data']]);
}
foreach ($pdo->query('SELECT id, data FROM content_records') as $r) {
    $baseline['content_records'][] = ['id' => (int) $r['id'], 'data' => (string) $r['data']];
}
$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');

file_put_contents($BASE, json_encode($baseline, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

echo "simulated production media state written to $SCRATCH\n";
foreach ($baseline['media'] as $m) {
    printf("  id %-3d %s  %s  file=%s\n", $m['id'], substr((string) $m['uuid'], 0, 8), $m['path'], $m['file_sha256'] ? 'present' : 'ABSENT');
}
echo '  gallery conflict: ' . $gallery . "\n";
echo '  content records: ' . count($baseline['content_records']) . "\n";
