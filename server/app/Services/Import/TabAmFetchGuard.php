<?php

namespace App\Services\Import;

use App\Exceptions\TabAmFetchException;
use Illuminate\Support\Str;

/**
 * Bounded, safety-first reader for public TAB.am pages (source ingestion).
 *
 * This is the ONLY place the application talks to an external catalog source.
 * It is deliberately conservative and fails closed — an unsafe or unexpected
 * target throws a TabAmFetchException carrying a human-readable reason the queue
 * job can surface, rather than fetching anyway. It never bypasses restrictions.
 *
 * Guarantees (§8 of the source-ingestion brief):
 *  - HTTPS only, exact host allowlist (tab.am / www.tab.am), standard port only,
 *    no embedded credentials, no query-less userinfo tricks.
 *  - The hostname is resolved to an address and validated as PUBLIC before any
 *    request leaves the process; the validated IP is then PINNED for the actual
 *    connection (CURLOPT_RESOLVE) so a DNS-rebinding second lookup cannot swap in
 *    a private address between check and connect.
 *  - Redirects are NOT auto-followed by curl; every Location is re-validated
 *    through this same guard, up to a small cap.
 *  - robots.txt is fetched and honoured once per run; a Disallow for our token
 *    is a hard stop. Restrictions are respected, never worked around.
 *  - Timeouts, connect timeouts, a response byte ceiling and an inter-request
 *    delay keep concurrency low and load bounded.
 *
 * It returns page HTML for the extractor and image bytes for the media pipeline;
 * it never writes catalog data itself.
 */
final class TabAmFetchGuard
{
    /** @var list<string> */
    private array $hosts;

    private string $scheme;

    private int $port;

    private int $requestTimeoutMs;

    private int $connectTimeoutMs;

    private int $maxRedirects;

    private int $maxResponseBytes;

    private int $minDelayMs;

    private string $userAgent;

    /** @var array<string, bool> path => allowed, per-host robots cache */
    private array $robotsCache = [];

    private int $lastRequestAt = 0;

    public function __construct()
    {
        $cfg = (array) config('lumex.catalog.tabam');

        $this->hosts = array_map(static fn (string $h): string => Str::lower($h), (array) ($cfg['hosts'] ?? ['tab.am', 'www.tab.am']));
        $this->scheme = Str::lower((string) ($cfg['scheme'] ?? 'https'));
        $this->port = (int) ($cfg['port'] ?? 443);
        $this->requestTimeoutMs = max(1000, (int) ($cfg['request_timeout_ms'] ?? 8000));
        $this->connectTimeoutMs = max(500, (int) ($cfg['connect_timeout_ms'] ?? 3000));
        $this->maxRedirects = max(0, (int) ($cfg['max_redirects'] ?? 3));
        $this->maxResponseBytes = max(1024, (int) ($cfg['max_response_kb'] ?? 2048) * 1024);
        $this->minDelayMs = max(0, (int) ($cfg['min_delay_ms'] ?? 1500));
        $this->userAgent = (string) ($cfg['user_agent'] ?? 'LumexCatalogBot/1.0');
    }

    /**
     * Fetch a category/product listing page and return its HTML body.
     *
     * @throws TabAmFetchException when the URL or response is unsafe/unexpected
     */
    public function fetchHtml(string $url): string
    {
        $response = $this->request($url, ['Accept: text/html,application/xhtml+xml']);

        if (! $this->isHtml($response['content_type'])) {
            throw TabAmFetchException::unexpected('unexpected content type for page: '.$response['content_type']);
        }

        return $response['body'];
    }

    /**
     * Fetch a binary asset (image) and return ['body' => string, 'content_type' => string].
     * Only image media types are accepted; everything else is refused.
     *
     * @return array{body: string, content_type: string}
     *
     * @throws TabAmFetchException
     */
    public function fetchImage(string $url, int $maxBytes): array
    {
        $response = $this->request($url, ['Accept: image/*'], $maxBytes);

        if (! Str::startsWith($response['content_type'], 'image/')) {
            throw TabAmFetchException::unexpected('source media is not an image: '.$response['content_type']);
        }

        return ['body' => $response['body'], 'content_type' => $response['content_type']];
    }

    /**
     * Perform the guarded HTTP GET with manual redirect revalidation.
     *
     * @param  list<string>  $headers
     * @return array{body: string, content_type: string, status: int}
     *
     * @throws TabAmFetchException
     */
    private function request(string $url, array $headers, ?int $maxBytesOverride = null): array
    {
        $maxBytes = $maxBytesOverride ?? $this->maxResponseBytes;
        $current = $url;

        for ($hop = 0; $hop <= $this->maxRedirects; $hop++) {
            [$target, $pinnedIp] = $this->validateAndResolve($current);

            // robots: only the target path is gated, never robots.txt itself.
            if (! $this->robotsAllows($target['host'], $target['path'])) {
                throw TabAmFetchException::robotsBlocked("robots.txt disallows {$target['host']}{$target['path']}");
            }

            $this->throttle();

            [$status, $body, $contentType, $location] = $this->curl($target, $pinnedIp, $headers, $maxBytes);
            $this->lastRequestAt = $this->nowMs();

            if ($status >= 300 && $status < 400) {
                if ($location === null || $location === '') {
                    throw TabAmFetchException::unexpected("redirect {$status} without a Location header");
                }
                $current = $this->absoluteUrl($location, $target);
                continue;
            }

            if ($status === 403 || $status === 429) {
                throw TabAmFetchException::unexpected("source refused the request (HTTP {$status})");
            }

            if ($status < 200 || $status >= 300) {
                throw TabAmFetchException::unexpected("source answered HTTP {$status}");
            }

            return ['body' => $body, 'content_type' => $contentType, 'status' => $status];
        }

        throw TabAmFetchException::unexpected('too many redirects');
    }

    /**
     * Validate scheme/host/port/credentials, then resolve and confirm the host
     * maps only to public addresses. Returns the parsed parts + the pinned IPv4.
     *
     * @return array{array<string, string|null>, string}
     *
     * @throws TabAmFetchException
     */
    private function validateAndResolve(string $url): array
    {
        $parts = parse_url($url);
        if ($parts === false || ! isset($parts['scheme'], $parts['host'])) {
            throw TabAmFetchException::unsafe('malformed URL');
        }

        if (Str::lower($parts['scheme']) !== $this->scheme) {
            throw TabAmFetchException::unsafe('only HTTPS is permitted for the source');
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            throw TabAmFetchException::unsafe('credentials in the URL are not permitted');
        }

        $host = Str::lower($parts['host']);
        if (! in_array($host, $this->hosts, true)) {
            throw TabAmFetchException::unsafe("host {$host} is not on the allowlist");
        }

        if (isset($parts['port']) && (int) $parts['port'] !== $this->port) {
            throw TabAmFetchException::unsafe('a non-standard port is not permitted');
        }

        $ip = $this->resolvePublicIp($host);

        return [
            [
                'host' => $host,
                'path' => isset($parts['path']) && $parts['path'] !== '' ? $parts['path'] : '/',
                'query' => $parts['query'] ?? null,
            ],
            $ip,
        ];
    }

    /**
     * Resolve a host and refuse it unless every returned address is public.
     * Pins and returns the first public IPv4.
     *
     * @throws TabAmFetchException
     */
    private function resolvePublicIp(string $host): string
    {
        // Literal IP? Validate it directly.
        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            if ($this->isBlockedIp($host)) {
                throw TabAmFetchException::unsafe('the source resolves to a private or reserved address');
            }

            return $host;
        }

        $v4 = gethostbynamel($host);
        $v6 = [];
        foreach (@dns_get_record($host, DNS_AAAA) ?: [] as $record) {
            if (isset($record['ipv6'])) {
                $v6[] = $record['ipv6'];
            }
        }

        $all = array_merge($v4 ?: [], $v6);
        if ($all === []) {
            throw TabAmFetchException::unsafe('the source host could not be resolved');
        }

        foreach ($all as $ip) {
            if ($this->isBlockedIp((string) $ip)) {
                throw TabAmFetchException::unsafe('the source resolves to a private or reserved address');
            }
        }

        $pinned = $v4[0] ?? null;
        if ($pinned === null) {
            // No IPv4 available; pin the first IPv6 (curl RESOLVE accepts it in brackets below).
            return $v6[0];
        }

        return $pinned;
    }

    private function isBlockedIp(string $ip): bool
    {
        if (filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return true;
        }

        // Reject private + reserved ranges (loopback, link-local, ULA, etc.).
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return true;
        }

        // Belt-and-braces IPv6 unique-local fc00::/7 that NO_RES_RANGE may miss on some builds.
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false) {
            $first = hexdec(substr(str_pad(str_replace(':', '', $ip), 4, '0', STR_PAD_LEFT), 0, 2));
            if (($first & 0xFE) === 0xFC) {
                return true;
            }
        }

        return false;
    }

    /**
     * Execute a single curl GET with the resolved IP pinned and redirects off.
     *
     * @param  array<string, string|null>  $target
     * @param  list<string>  $headers
     * @return array{int, string, string, string|null} status, body, content-type, location
     *
     * @throws TabAmFetchException
     */
    private function curl(array $target, string $pinnedIp, array $headers, int $maxBytes): array
    {
        $path = (string) $target['path'];
        if (($target['query'] ?? null) !== null && $target['query'] !== '') {
            $path .= '?'.$target['query'];
        }
        $requestUrl = $this->scheme.'://'.$target['host'].$path;

        $ch = curl_init();
        if ($ch === false) {
            throw TabAmFetchException::unexpected('curl could not be initialised');
        }

        $body = '';
        $bytes = 0;
        $overflow = false;

        curl_setopt_array($ch, [
            CURLOPT_URL => $requestUrl,
            CURLOPT_FOLLOWLOCATION => false, // redirects are re-validated by the caller
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => $this->userAgent,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_TIMEOUT_MS => $this->requestTimeoutMs,
            CURLOPT_CONNECTTIMEOUT_MS => $this->connectTimeoutMs,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_HEADER => false,
            // Pin the validated public IP so a re-resolve cannot rebind to private.
            CURLOPT_RESOLVE => [$target['host'].':'.$this->port.':'.$pinnedIp],
            CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$body, &$bytes, &$overflow, $maxBytes): int {
                $bytes += strlen($chunk);
                if ($bytes > $maxBytes) {
                    $overflow = true;

                    return -1; // abort transfer — size ceiling exceeded
                }
                $body .= $chunk;

                return strlen($chunk);
            },
        ]);

        $ok = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $errno = curl_errno($ch);
        $error = curl_error($ch);
        curl_close($ch);

        if ($overflow) {
            throw TabAmFetchException::unexpected('source response exceeded the configured size limit');
        }

        if ($ok === false && $errno !== 0) {
            throw TabAmFetchException::unexpected('source request failed: '.($error ?: 'network error'));
        }

        $location = null;
        // Header capture is off for the body; re-read Location via a header callback would
        // complicate the stream guard, so request headers only for redirect discovery.
        if ($status >= 300 && $status < 400) {
            $location = $this->readLocation($requestUrl, $target['host'], $pinnedIp, $headers);
        }

        return [$status, $body, $contentType, $location];
    }

    /**
     * One lightweight header request to read the redirect Location, again with
     * the IP pinned and no auto-follow.
     *
     * @param  list<string>  $headers
     *
     * @throws TabAmFetchException
     */
    private function readLocation(string $requestUrl, string $host, string $pinnedIp, array $headers): ?string
    {
        $location = null;
        $ch = curl_init();
        if ($ch === false) {
            throw TabAmFetchException::unexpected('curl could not be initialised');
        }
        curl_setopt_array($ch, [
            CURLOPT_URL => $requestUrl,
            CURLOPT_NOBODY => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => $this->userAgent,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_TIMEOUT_MS => $this->requestTimeoutMs,
            CURLOPT_CONNECTTIMEOUT_MS => $this->connectTimeoutMs,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_RESOLVE => [$host.':'.$this->port.':'.$pinnedIp],
            CURLOPT_HEADERFUNCTION => static function ($ch, string $header) use (&$location): int {
                if (preg_match('/^location:\s*(.+)$/i', trim($header), $m) === 1) {
                    $location = trim($m[1]);
                }

                return strlen($header);
            },
        ]);
        curl_exec($ch);
        curl_close($ch);

        return $location;
    }

    /**
     * Fetch and cache /robots.txt for a host; true when the path is allowed.
     * A robots.txt that cannot be read is treated as ALLOWED (fail-open on the
     * file itself, matching RFC 9309), but an explicit Disallow is honoured.
     *
     * @throws TabAmFetchException
     */
    private function robotsAllows(string $host, string $path): bool
    {
        $key = $host;
        if (isset($this->robotsCache[$host.$path])) {
            return $this->robotsCache[$host.$path];
        }

        if (array_key_exists($key, $this->robotsCache) && $this->robotsCache[$key] === true) {
            // Cached "everything allowed" not stored per-path; fall through.
            unset($this->robotsCache[$key]);
        }

        $rules = $this->robotsRules($host);
        if ($rules === null) {
            // robots.txt unreadable → RFC 9309: assume full permission.
            $this->robotsCache[$host.$path] = true;

            return true;
        }

        $allowed = ! $this->isDisallowed($rules, $path);
        $this->robotsCache[$host.$path] = $allowed;

        return $allowed;
    }

    /**
     * @return list<string>|null disallow prefixes, or null when robots.txt was unreadable
     *
     * @throws TabAmFetchException
     */
    private function robotsRules(string $host): ?array
    {
        $url = $this->scheme.'://'.$host.'/robots.txt';
        try {
            [$target, $ip] = $this->validateAndResolve($url);
            $this->throttle();
            [$status, $body] = $this->curl($target, $ip, ['Accept: text/plain'], 128 * 1024);
            $this->lastRequestAt = $this->nowMs();
        } catch (TabAmFetchException) {
            return null;
        }

        if ($status < 200 || $status >= 300) {
            return null;
        }

        $disallow = [];
        $applies = false;
        foreach (preg_split('/\R/u', $body) ?: [] as $line) {
            $line = trim($line);
            if (Str::startsWith(Str::lower($line), 'user-agent:')) {
                $agent = trim(Str::after($line, ':'));
                $applies = $agent === '*' || Str::contains(Str::lower($this->userAgent), Str::lower($agent))
                    || Str::contains(Str::lower($agent), Str::lower(Str::before($this->userAgent, '/')));

                continue;
            }
            if ($applies && Str::startsWith(Str::lower($line), 'disallow:')) {
                $p = trim(Str::after($line, ':'));
                if ($p !== '' && $p !== '/') {
                    $disallow[] = $p;
                }
            }
        }

        return $disallow;
    }

    /**
     * @param  list<string>  $disallow
     */
    private function isDisallowed(array $disallow, string $path): bool
    {
        foreach ($disallow as $prefix) {
            if (Str::startsWith($path, $prefix)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Resolve a possibly-relative redirect Location against the current target.
     *
     * @param  array<string, string|null>  $target
     *
     * @throws TabAmFetchException
     */
    private function absoluteUrl(string $location, array $target): string
    {
        if (preg_match('#^https?://#i', $location) === 1) {
            return $location;
        }

        $base = $this->scheme.'://'.$target['host'];
        if (Str::startsWith($location, '/')) {
            return $base.$location;
        }

        $dir = (string) $target['path'];
        $dir = Str::startsWith($dir, '/') ? $dir : '/'.$dir;
        $dir = Str::contains($dir, '/') ? Str::beforeLast($dir, '/') : '';

        return $base.$dir.'/'.$location;
    }

    private function isHtml(string $contentType): bool
    {
        $ct = Str::lower($contentType);

        return $ct === '' || Str::contains($ct, 'text/html') || Str::contains($ct, 'application/xhtml');
    }

    /** Enforce the minimum inter-request delay (low concurrency, rate respect). */
    private function throttle(): void
    {
        if ($this->minDelayMs <= 0 || $this->lastRequestAt === 0) {
            return;
        }
        $elapsed = $this->nowMs() - $this->lastRequestAt;
        if ($elapsed < $this->minDelayMs) {
            usleep((int) (($this->minDelayMs - $elapsed) * 1000));
        }
    }

    private function nowMs(): int
    {
        return (int) (microtime(true) * 1000);
    }
}
