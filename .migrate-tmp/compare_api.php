<?php
/**
 * Storefront read-path comparison: the live source API (real `lumex` DB, port 8000)
 * against the API served from the MIGRATED rehearsal schema (port 8001).
 *
 * This is the closest possible rehearsal of "what https://lumex.am will answer" —
 * same application code, same routes, same pricing/availability services, only the
 * database differs. Hostnames are normalised before comparison because the migrated
 * rows legitimately carry the production origin in their absolute image URLs.
 *
 *   php .migrate-tmp/compare_api.php
 *
 * Read-only: GET requests only.
 */
declare(strict_types=1);

$SRC = 'http://127.0.0.1:8000';
$DST = 'http://127.0.0.1:8001';

function getJson(string $url): array
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 40]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $j = json_decode((string) $body, true);
    return ['code' => $code, 'json' => is_array($j) ? $j : null, 'raw' => (string) $body];
}

/** strip host so a dev/prod origin difference never masks a real payload difference */
function norm(mixed $v): string
{
    $s = json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $s = preg_replace('#https?://(localhost:8000|127\.0\.0\.1:8000|127\.0\.0\.1:8001|lumex\.am)#', 'ORIGIN', (string) $s);
    // per-request noise that must never be compared
    $s = preg_replace('/"(request_id|trace_id|lumex_request_id|timestamp|server_time|now)":\s*"[^"]*"/', '"$1":"…"', $s);
    return $s;
}

$ENDPOINTS = [
    '/api/v1/catalog/categories',
    '/api/v1/catalog/categories?locale=hy',
    '/api/v1/catalog/categories?locale=ru',
    '/api/v1/catalog/brands',
    '/api/v1/catalog/products?per_page=50',
    '/api/v1/catalog/products?per_page=50&locale=hy',
    '/api/v1/catalog/products?per_page=50&locale=ru',
    '/api/v1/catalog/products/1',
    '/api/v1/catalog/products/2',
    '/api/v1/catalog/products/3',
    '/api/v1/catalog/products/4',
    '/api/v1/catalog/search?expanded=1&q=vieir',
    '/api/v1/catalog/filters',
    '/api/v1/pricing/price-cards?product_id=1',
];

$same = 0;
$diff = 0;
echo "== source ($SRC) vs migrated rehearsal ($DST) ==\n\n";
foreach ($ENDPOINTS as $ep) {
    $a = getJson($SRC . $ep);
    $b = getJson($DST . $ep);
    if ($a['code'] !== $b['code']) {
        printf("  %-52s HTTP %s vs %s  DIFF\n", $ep, $a['code'], $b['code']);
        $diff++;
        continue;
    }
    if ($a['json'] === null || $b['json'] === null) {
        printf("  %-52s non-JSON (%s / %s)\n", $ep, substr($a['raw'], 0, 40), substr($b['raw'], 0, 40));
        $diff++;
        continue;
    }
    $na = norm($a['json']);
    $nb = norm($b['json']);
    if ($na === $nb) {
        printf("  %-52s HTTP %s  identical\n", $ep, $a['code']);
        $same++;
    } else {
        printf("  %-52s HTTP %s  DIFFERS (%d vs %d bytes)\n", $ep, $a['code'], strlen($na), strlen($nb));
        $diff++;
        // show where they part
        $min = min(strlen($na), strlen($nb));
        $i = 0;
        while ($i < $min && $na[$i] === $nb[$i]) { $i++; }
        echo '      first divergence @' . $i . "\n";
        echo '      src: ' . substr($na, max(0, $i - 40), 130) . "\n";
        echo '      dst: ' . substr($nb, max(0, $i - 40), 130) . "\n";
    }
}

/* ---- the numbers the operator asked to see, read straight off the migrated API ---- */
echo "\n-- migrated storefront values --\n";
$list = getJson($DST . '/api/v1/catalog/products?per_page=50');
$items = $list['json']['items'] ?? $list['json']['data'] ?? [];
printf("  products listed: %d (total=%s)\n", count($items), $list['json']['total'] ?? '?');
foreach ($items as $p) {
    printf(
        "    #%-3s %-9s %-28s price=%-10s compare=%-10s disc=%-6s final=%-10s avail=%-12s stock=%-4s imgs=%d\n",
        $p['id'] ?? '-', $p['internal_code'] ?? ($p['lx_code'] ?? '-'), substr((string) ($p['slug'] ?? ''), 0, 26),
        $p['price_minor'] ?? ($p['base_price_minor'] ?? '-'), $p['compare_at_price_minor'] ?? '-',
        isset($p['discount_percent']) ? $p['discount_percent'] . '%' : '-',
        $p['final_price_minor'] ?? ($p['price']['final_minor'] ?? '-'),
        $p['availability'] ?? ($p['availability_status'] ?? '-'),
        $p['stock_qty'] ?? ($p['on_hand'] ?? '-'),
        is_array($p['images'] ?? null) ? count($p['images']) : 0
    );
    if (($p['id'] ?? null) === 1) { echo '      raw keys: ' . implode(',', array_keys($p)) . "\n"; }
}
$detail = getJson($DST . '/api/v1/catalog/products/1');
$d = $detail['json']['data'] ?? $detail['json'] ?? [];
echo "\n  product 1 detail keys: " . implode(',', array_keys(is_array($d) ? $d : [])) . "\n";
echo '  cost leakage in detail payload: ' . (preg_match('/cost_price|cost_minor|"cost"/', (string) json_encode($d)) ? 'PRESENT (FAIL)' : 'none') . "\n";
echo '  localhost leakage in detail payload: ' . (preg_match('/localhost|127\.0\.0\.1/', (string) json_encode($d)) ? 'PRESENT (FAIL)' : 'none') . "\n";
$hy = getJson($DST . '/api/v1/catalog/products/1?locale=hy');
$hyd = $hy['json']['data'] ?? $hy['json'] ?? [];
echo '  hy name: ' . ($hyd['name'] ?? '-') . "\n";

echo "\nRESULT: $same identical, $diff differing\n";
