<?php
/**
 * LUMEX — post-migration public verification.
 *
 * Compares the LIVE production API (https://lumex.am) against the local source API
 * (http://127.0.0.1:8000) entity by entity, then verifies media bytes over HTTPS against
 * the staged manifest and scans production payloads for leaked development URLs or
 * confidential cost fields.
 *
 *   php verify_public.php            # compare + assert
 *   php verify_public.php --quiet    # assertions only
 *
 * Read-only: performs GETs only, never writes.
 */
declare(strict_types=1);

$LOCAL = 'http://127.0.0.1:8000';
$PROD = 'https://lumex.am';
$QUIET = in_array('--quiet', $argv, true);

$FAIL = [];
$PASS = [];
$DIFF = [];

function say(string $m): void
{
    global $QUIET;
    if (!$QUIET) echo $m . "\n";
}
function getJson(string $url): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_HTTPHEADER => ['Accept: application/json', 'User-Agent: lumex-migration-verify/1.0'],
    ]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($body === false) $body = '';
    return ['code' => $code, 'raw' => (string) $body, 'err' => $err, 'json' => json_decode((string) $body, true)];
}
function norm(mixed $v): mixed
{
    if (is_array($v)) {
        foreach ($v as $k => $x) $v[$k] = norm($x);
        return $v;
    }
    if (is_string($v)) {
        return str_replace([$LOCAL, $PROD, 'http://localhost:8000'], '{{ORIGIN}}', $v);
    }
    return $v;
}
function flatten(mixed $v, string $path = ''): array
{
    $out = [];
    if (is_array($v)) {
        if ($v === []) return [$path => '[]'];
        $seq = array_keys($v) === range(0, count($v) - 1);
        foreach ($v as $k => $x) {
            $out += flatten($x, $path . ($seq ? "[$k]" : ($path === '' ? "$k" : ".$k")));
        }
        return $out;
    }
    return [$path => var_export($v, true)];
}
function cmp(string $label, string $path, array $keys = []): array
{
    global $FAIL, $PASS, $DIFF;
    $a = getJson($GLOBALS['LOCAL'] . $path);
    $b = getJson($GLOBALS['PROD'] . $path);
    if ($a['code'] !== 200 || $b['code'] !== 200) {
        $FAIL[] = "$label: http local={$a['code']} prod={$b['code']}";
        return [$a['json'], $b['json']];
    }
    $na = norm($a['json']);
    $nb = norm($b['json']);
    $fa = flatten($na);
    $fb = flatten($nb);
    $diffs = [];
    foreach (array_unique(array_merge(array_keys($fa), array_keys($fb))) as $k) {
        $x = $fa[$k] ?? '**ABSENT**';
        $y = $fb[$k] ?? '**ABSENT**';
        if ($x !== $y) $diffs[] = "$k: local=" . substr((string) $x, 0, 60) . " prod=" . substr((string) $y, 0, 60);
    }
    if ($diffs === []) {
        $PASS[] = "$label: identical to local source";
    } else {
        $DIFF[$label] = $diffs;
        $FAIL[] = "$label: " . count($diffs) . " field difference(s) vs local";
    }
    say(sprintf('%-34s local %s  prod %s  %s', $label, $a['err'] ?: '', $b['err'] ?: '', $diffs === [] ? 'MATCH' : 'DIFF(' . count($diffs) . ')'));
    return [$a['json'], $b['json']];
}

echo "== LUMEX production verification vs local source ==\n\n-- endpoint parity --\n";

// 1. taxonomy
[$locCat, $prodCat] = cmp('categories', '/api/v1/catalog/categories');
[$locBrd, $prodBrd] = cmp('brands', '/api/v1/catalog/brands');

// 2. catalog (parent level) and expanded (variant cards)
[$locProd, $prodProd] = cmp('products (parent)', '/api/v1/catalog/products?per_page=50');
[$locExp, $prodExp] = cmp('products (expanded)', '/api/v1/catalog/products?per_page=50&expanded=1');

// 3. search + filters
foreach (['VIEIR', 'V343562-C', 'Սև', 'hover'] as $q) {
    cmp('search q=' . $q, '/api/v1/catalog/search?q=' . rawurlencode($q) . '&expanded=1');
}
cmp('filters/facets', '/api/v1/catalog/filters?expanded=1');

// 4. every product detail page, by slug
$slugs = [];
foreach (($locProd['items'] ?? []) as $it) $slugs[] = $it['slug'] ?? '';
$slugs = array_values(array_filter($slugs));
say('');
say('-- product detail pages (' . count($slugs) . ' local slugs) --');
foreach ($slugs as $s) {
    cmp('detail ' . $s, '/api/v1/catalog/products/' . rawurlencode($s));
}

// 5. explicit assertions on production payload (independent of local diffing)
say('');
say('-- production assertions --');
$assert = function (bool $cond, string $msg) use (&$FAIL, &$PASS) {
    if ($cond) $PASS[] = $msg; else $FAIL[] = $msg;
};
$prodItems = $prodProd['items'] ?? [];
$prodExpItems = $prodExp['items'] ?? [];
$assert(count($prodBrd['items'] ?? []) === 4, 'brands visible on production: expected 4, got ' . count($prodBrd['items'] ?? []));
$assert(count($prodCat['items'] ?? []) >= 1, 'categories visible on production: got ' . count($prodCat['items'] ?? []));
$assert(($prodProd['total'] ?? 0) === 4, 'published parent products on production: expected 4, got ' . (int) ($prodProd['total'] ?? 0));
$assert(count($prodExpItems) === 5, 'expanded catalog cards (4 products + 1 variant): expected 5, got ' . count($prodExpItems));

$keys = array_map(fn($i) => $i['catalogKey'] ?? '?', $prodExpItems);
sort($keys);
$assert($keys === ['product:1', 'product:2', 'product:3', 'product:4', 'variant:1'],
    'expanded sellable identity = product:1..4 + variant:1, got ' . json_encode($keys));

$skus = array_map(fn($i) => $i['sku'] ?? '?', $prodItems);
sort($skus);
$assert($skus === ['V113562', 'V283562', 'V343562', 'V393562'], 'manufacturer SKUs preserved, got ' . json_encode($skus));

// prices, discounts, availability per card, against the known local source values
$expect = [
    'product:1' => ['sku' => 'V343562', 'stock' => 5],
    'product:2' => ['sku' => 'V283562', 'stock' => 6],
    'product:3' => ['sku' => 'V113562', 'stock' => 5],
    'product:4' => ['sku' => 'V393562', 'stock' => 5],
    'variant:1' => ['sku' => 'V343562-C', 'stock' => 5],
];
foreach ($prodExpItems as $it) {
    $k = $it['catalogKey'] ?? '?';
    $e = $expect[$k] ?? null;
    if ($e === null) { $FAIL[] = "unexpected production card $k"; continue; }
    $assert(($it['sku'] ?? null) === $e['sku'], "$k sku = {$e['sku']}");
    $st = $it['stockQuantity'] ?? $it['stock'] ?? null;
    if ($st !== null) {
        $assert((int) $st === $e['stock'], "$k on-hand stock = {$e['stock']} (got " . (int) $st . ')');
    } else {
        $assert(in_array($it['availability'] ?? '', ['available', 'in_stock', 'out_of_stock'], true), "$k exposes a tri-state availability");
    }
    $assert(!empty($it['price']) || isset($it['effectivePrice']), "$k exposes an effective price");
    $p = $it['price'] ?? $it['effectivePrice'] ?? null;
    $o = $it['originalPrice'] ?? $it['basePrice'] ?? null;
    $d = $it['discountPercent'] ?? null;
    say(sprintf('   %-11s price=%s original=%s discount=%s%% availability=%s stock=%s', $k, json_encode($p), json_encode($o), json_encode($d), json_encode($it['availability'] ?? '?'), json_encode($st)));
    if (is_numeric($p) && is_numeric($o) && $o > 0) {
        $want = round((1 - $p / $o) * 100);
        if ($d !== null) {
            $assert(abs($want - (int) $d) <= 1, "$k discount %% matches price ratio (declared " . (int) $d . ', computed ' . $want . ')');
        }
    }
}

// 6. confidentiality + leak scan across everything production just returned
say('');
say('-- leak scan --');
$raws = '';
foreach (['/api/v1/catalog/categories', '/api/v1/catalog/brands', '/api/v1/catalog/products?per_page=50',
          '/api/v1/catalog/products?per_page=50&expanded=1', '/api/v1/catalog/search?q=VIEIR&expanded=1',
          '/api/v1/catalog/filters?expanded=1'] as $p) {
    $raws .= getJson($PROD . $p)['raw'];
}
foreach ($slugs as $s) $raws .= getJson($PROD . '/api/v1/catalog/products/' . rawurlencode($s))['raw'];
foreach ([['localhost', 'development host "localhost"'], ['127.0.0.1', 'loopback host'],
          ['cost_price_minor', 'raw cost column'], ['"costPrice"', 'exposed cost price'],
          ['"created_by"', 'exposed auditor column']] as [$needle, $what]) {
    $hits = substr_count($raws, $needle);
    $assert($hits === 0, "no $what in public payloads (" . $hits . ' hit(s))');
}

// 7. media bytes over TLS, against the staged manifest
say('');
say('-- media parity over HTTPS --');
$manifest = json_decode((string) file_get_contents(__DIR__ . '/bundle/media_manifest.json'), true);
$good = $bad = [];
foreach ($manifest as $rel => $meta) {
    $ch = curl_init($PROD . '/storage/' . $rel);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 40,
        CURLOPT_HTTPHEADER => ['User-Agent: lumex-migration-verify/1.0']]);
    $body = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $h = hash('sha256', $body);
    if ($code === 200 && hash_equals($meta['sha256'], $h)) {
        $good[] = $rel;
    } else {
        $bad[] = "$rel (http $code, sha " . substr($h, 0, 12) . ' vs ' . substr($meta['sha256'], 0, 12) . ')';
    }
}
say('   served identical to source: ' . count($good) . '/' . count($manifest));
foreach ($bad as $b) say('   MISMATCH ' . $b);
$assert($bad === [], 'all ' . count($manifest) . ' catalog media files served from lumex.am with matching sha256 (' . count($good) . ' ok, ' . count($bad) . ' bad)');

// 8. category image URLs now point at production
$catUrls = [];
foreach (($prodCat['items'] ?? []) as $c) {
    if (!empty($c['image'])) $catUrls[] = $c['image'];
}
$assert($catUrls !== [], 'categories expose image URLs (' . count($catUrls) . ')');
$badOrigin = array_filter($catUrls, fn($u) => !str_starts_with((string) $u, $PROD . '/storage/'));
$assert($badOrigin === [], 'every category image URL is served from ' . $PROD . '/storage/ (offenders: ' . implode(',', $badOrigin) . ')');

// 9. the storefront itself
say('');
say('-- storefront HTML --');
foreach (['/', '/catalog', '/catalog?expanded=1'] as $p) {
    $r = getJson($PROD . $p);
    $assert($r['code'] === 200, "GET $p -> {$r['code']}");
}

echo "\n== PASS (" . count($PASS) . ") ==\n";
foreach ($PASS as $p) echo "  ok   $p\n";
if ($FAIL !== []) {
    echo "\n== FAIL (" . count($FAIL) . ") ==\n";
    foreach ($FAIL as $f) echo "  FAIL $f\n";
}
if ($DIFF !== [] && !$QUIET) {
    echo "\n== field diffs (first 12 per endpoint) ==\n";
    foreach ($DIFF as $label => $ds) {
        echo "--- $label\n";
        foreach (array_slice($ds, 0, 12) as $d) echo "    $d\n";
    }
}
echo "\nRESULT: " . ($FAIL === [] ? 'VERIFIED CLEAN' : 'ISSUES FOUND') . "\n";
exit($FAIL === [] ? 0 : 1);
