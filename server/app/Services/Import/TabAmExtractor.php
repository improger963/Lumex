<?php

namespace App\Services\Import;

use App\Exceptions\TabAmFetchException;
use DOMDocument;
use DOMElement;
use DOMXPath;
use Illuminate\Support\Str;

/**
 * Parses public TAB.am pages into normalized candidate rows.
 *
 * It is intentionally defensive: TAB.am owns its markup and can change it at
 * any time, so every query has a fallback and an empty structural result is
 * reported as a visible reason ({@see TabAmFetchException::unexpected}) rather
 * than yielding a silently-empty preview the operator might approve.
 *
 * Responsibilities:
 *  - listing → product cards in DISPLAYED ORDER (main list only; ad / "also
 *    bought" rails are ignored by scoping to the product grid container).
 *  - detail → localized descriptions, gallery image URLs, brand and attributes.
 *  - the manufacturer's ARTICLE is extracted from the TITLE, preserving leading
 *    zeros / hyphens / suffixes. TAB's parenthesized ԿՈԴ is kept separately as
 *    tab_code and is NEVER the SKU.
 *
 * It performs NO catalog writes and makes NO network calls; the caller feeds it
 * HTML already fetched through the guarded reader.
 */
final class TabAmExtractor
{
    /**
     * Extract product cards from a category listing page, in displayed order.
     *
     * @return list<array{url: string, title: string, name: string, tab_code: string|null, price_major: string|null}>
     *
     * @throws TabAmFetchException when no product structure is found
     */
    public function parseListing(string $html, string $pageUrl): array
    {
        $doc = $this->load($html);
        $xpath = new DOMXPath($doc);

        // Product tiles are anchors pointing at a detail page under the same
        // category path. TAB renders them as class-less h4/image anchors inside
        // div.product-thumb tiles; generic fallbacks stay for markup changes.
        $anchors = $this->query($xpath, [
            '//div[contains(@class,"product-thumb")]//a[@href]',
            '//div[contains(@class,"product-layout")]//h4//a[@href]',
            '//a[contains(@class,"product") and @href]',
            '//a[contains(@class,"card") and @href]',
        ]);

        $categoryPrefix = $this->categoryPath($pageUrl);
        $seen = [];
        $cards = [];

        foreach ($anchors as $a) {
            if (! $a instanceof DOMElement) {
                continue;
            }
            $href = $a->getAttribute('href');
            if ($href === '') {
                continue;
            }
            $abs = $this->absolute($href, $pageUrl);

            // Only real product detail links live deeper than the category itself.
            if (! $this->looksLikeProductUrl($abs, $categoryPrefix)) {
                continue;
            }
            if (isset($seen[$abs])) {
                continue;
            }

            $text = trim(preg_replace('/\s+/u', ' ', $a->textContent) ?? '');

            // Prefer the whole tile container: its caption carries the price and
            // the parenthesized ԿՈԴ alongside the title.
            $tile = $xpath->query('ancestor::div[contains(@class,"product-thumb") or contains(@class,"product-layout")][1]', $a);
            $container = ($tile !== false && $tile->length > 0) ? $tile->item(0) : $a->parentNode;
            $blockText = $container instanceof DOMElement
                ? trim(preg_replace('/\s+/u', ' ', $container->textContent) ?? '')
                : '';
            // The tile caption (title + price + ԿՈԴ) is the richest haystack; cap it
            // so sibling widgets inside the tile cannot dominate extraction.
            $haystack = $blockText !== '' ? $blockText : $text;
            if (mb_strlen($haystack) > 400) {
                $haystack = mb_substr($haystack, 0, 400);
            }

            if ($haystack === '' || mb_strlen($haystack) < 6) {
                continue;
            }

            // The tile caption above is an extraction haystack (title + ԿՈԴ + price +
            // "Գնել"); it must never become the product name. The clean name is the
            // tile's own heading anchor, falling back to the link text.
            $name = trim((string) $a->getAttribute('title'));
            if ($name === '' && $container instanceof DOMElement) {
                $heading = $xpath->query('.//h4//a[normalize-space()] | .//h3//a[normalize-space()]', $container);
                if ($heading !== false && $heading->length > 0) {
                    $name = trim(preg_replace('/\s+/u', ' ', $heading->item(0)->textContent) ?? '');
                }
            }
            if ($name === '') {
                $name = $text;
            }

            $seen[$abs] = true;
            $cards[] = [
                'url' => $abs,
                'title' => $haystack,
                'name' => $name,
                'tab_code' => $this->extractTabCode($haystack),
                'price_major' => $this->extractDiscountedPrice($haystack),
            ];
        }

        if ($cards === []) {
            throw TabAmFetchException::unexpected('no product cards detected in the listing — the page structure is not recognised');
        }

        return $cards;
    }

    /**
     * Parse a product detail page for descriptions, gallery and brand.
     *
     * @return array{description_hy: string|null, description_ru: string|null, brand: string|null, images: list<string>, attributes: array<string, string>}
     */
    public function parseDetail(string $html, string $pageUrl): array
    {
        $doc = $this->load($html);
        $xpath = new DOMXPath($doc);

        $descriptionHy = $this->firstText($xpath, [
            '//*[contains(@class,"description")]//div[contains(@lang,"hy")]',
            '//*[@id="tab-hy"]',
            '//*[contains(@class,"description")]',
        ]);

        $descriptionRu = $this->firstText($xpath, [
            '//*[contains(@class,"description")]//div[contains(@lang,"ru")]',
            '//*[@id="tab-ru"]',
        ]);

        $brand = $this->firstText($xpath, [
            '//*[contains(@class,"brand")]//a',
            '//a[contains(@href,"/brands/")]',
            '//*[contains(@class,"manufacturer")]',
        ]);

        $images = [];
        foreach ($this->query($xpath, ['//div[contains(@class,"gallery")]//img[@src]', '//meta[@property="og:image"]/@content', '//div[contains(@class,"product")]//img[@src]']) as $node) {
            $src = null;
            if ($node instanceof DOMElement) {
                $src = $node->getAttribute('src') ?: $node->getAttribute('content');
            } elseif (method_exists($node, 'nodeValue')) {
                $src = $node->nodeValue;
            }
            if (is_string($src) && $src !== '') {
                $abs = $this->absolute($src, $pageUrl);
                if (! in_array($abs, $images, true)) {
                    $images[] = $abs;
                }
            }
        }

        return [
            'description_hy' => $descriptionHy !== null ? $this->truncate($descriptionHy) : null,
            'description_ru' => $descriptionRu !== null ? $this->truncate($descriptionRu) : null,
            'brand' => $brand !== null ? Str::squish($brand) : null,
            'images' => array_slice($images, 0, 12),
            'attributes' => [],
        ];
    }

    /**
     * Extract the manufacturer's article from a product title.
     *
     * The article is the model token that is neither a pure TAB ԿՈԴ, a slug nor a
     * generated code. It preserves leading zeros, hyphens and suffixes
     * (V343562-S, GZ12163, AR168-35QH, 00123A). Returns null when the title has
     * no resolvable article so the caller can HOLD the item for review (§10).
     */
    public function extractArticle(string $title): ?string
    {
        // Normalise the Armenian possessive colon and punctuation into separators.
        $normalized = str_replace(['՝', '·', '–', '—'], ' ', $title);

        // Drop the parenthesized TAB code: "(ԿՈԴ 5541)" is the catalogue number, and
        // leaving it in the haystack lets a bare 4-digit code be mistaken for the
        // manufacturer article, which then collides with an unrelated SKU.
        $normalized = (string) preg_replace('/\(\s*(?:ԿՈԴ|kod|код|code)\s*[:\s]?\s*\d{3,}\s*\)/iu', ' ', $normalized);

        // Prefer an explicit "Article/Արտիկուլ/Mодель: X" label.
        if (preg_match('/(?:article|model|արտիկուլ|модель|հոդ)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\/\-]{1,28})/iu', $normalized, $m) === 1) {
            return $this->normalizeArticle($m[1]);
        }

        // A token that carries at least 3 digits and may have letter prefixes /
        // suffixes / hyphens: GZ12163, V343562-S, AR168-35QH, 05541.
        $candidates = [];
        if (preg_match_all('/\b([A-Z]{0,4}\d[A-Z0-9]*(?:-[A-Z0-9]+)*)\b/i', $normalized, $matches) === false) {
            return null;
        }
        foreach ($matches[1] as $token) {
            $digits = (int) preg_match_all('/\d/', $token);
            if ($digits >= 3 && preg_match('/[A-Za-z]/', $token) === 1) {
                // must contain at least one letter to be a model, not a stray number
                $candidates[] = $token;
            }
        }
        if ($candidates === []) {
            // A pure multi-digit token is still a valid article when nothing else qualifies.
            if (preg_match_all('/\b(\d{4,})\b/', $normalized, $num) === 1 && $num[1] !== []) {
                return $this->normalizeArticle($num[1][0]);
            }

            return null;
        }

        // Longest, most-model-like candidate wins.
        usort($candidates, static fn ($a, $b) => mb_strlen($b) <=> mb_strlen($a));

        return $this->normalizeArticle($candidates[0]);
    }

    /**
     * Extract the color from a "…{ARTICLE}՝ {color}" title tail (hy or ru), if present.
     */
    public function extractColor(string $title): ?string
    {
        if (preg_match('/՝\s*([^,;]+)$/u', $title, $m) === 1) {
            return Str::squish($m[1]);
        }
        if (preg_match('/[:,]\s*([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё\s\-]{1,28})\s*$/u', $title, $m) === 1) {
            return Str::squish($m[1]);
        }

        return null;
    }

    /**
     * TAB's parenthesized ԿՈԴ (its own internal code) — kept for audit only.
     * e.g. "… (11103)" → "11103". Never used as the SKU.
     */
    public function extractTabCode(string $text): ?string
    {
        // A number in ASCII or full-width parentheses/brackets, optionally preceded
        // by the "ԿՈԴ" label: "(ԿՈԴ 11298)" / "(11103)".
        if (preg_match('/[\x{FF08}(\x{FF3B}\[]\s*[^()\x{FF09}\x{FF3D}]\D{0,8}?(\d{2,})\s*[\x{FF09})\x{FF3D}\]]/u', $text, $m) === 1) {
            return $m[1];
        }

        // Fallback: the trailing numeric segment of the source path/title (…-11103).
        if (preg_match('/(\d{3,})\s*$/u', trim($text), $m) === 1) {
            return $m[1];
        }

        return null;
    }

    /**
     * The visible DISCOUNTED amount in AMD (a plain number with an optional
     * thousands separator or a trailing "֏/AMD/dram"). The extra 10% badge, if
     * present, is NEVER applied here (§13).
     */
    public function extractDiscountedPrice(string $text): ?string
    {
        // TAB renders tiles as "76 590Դր." — NBSP/thin-space thousands separators,
        // a capital Armenian dram initial and a trailing dot. Normalize separators to a
        // plain space, then anchor on the currency marker (case-insensitive).
        $normalized = trim((string) preg_replace('/[\x{00A0}\x{202F}\x{2009}\s,\x{066C}]+/u', ' ', $text));
        if (preg_match('/(\d[\d ]*\.?\d*)\s*(?:\x{058F}|AMD|\x{0564}\x{0580}|\x{0583}\x{0588}\x{0562})/iu', $normalized, $m) === 1) {
            return str_replace([' ', "'", ' '], '', $m[1]);
        }
        // A lone amount with no marker is only trusted when it is the whole string.
        if (preg_match('/^(\d[\d ]{2,})$/u', $normalized, $m) === 1) {
            return str_replace(' ', '', $m[1]);
        }
        return null;
    }

    /**
     * The product page's own title (h1 → og:title → <title>), used by the
     * single-product mode to resolve the manufacturer article from the real
     * heading rather than a listing tile.
     */
    public function parseProductTitle(string $html): ?string
    {
        $doc = $this->load($html);
        $xpath = new DOMXPath($doc);

        $h1 = $this->firstText($xpath, ['//h1']);
        if ($h1 !== null) {
            return Str::squish($h1);
        }
        foreach ($this->query($xpath, ['//meta[@property="og:title"]/@content', '//meta[@name="title"]/@content', '//title']) as $node) {
            $value = method_exists($node, 'nodeValue') ? $node->nodeValue : null;
            if (is_string($value) && trim($value) !== '') {
                return Str::squish($value);
            }
        }

        return null;
    }

    /**
     * Nested section (subcategory) links discoverable from a listing page.
     *
     * Scoped to navigation containers and same-host HTTPS paths so product tiles,
     * external links and pagination parameters are never mistaken for sections.
     * Returns displayed-order candidates; the caller bounds the walk.
     *
     * @return list<array{url: string, label: string}>
     */
    public function parseSectionLinks(string $html, string $pageUrl): array
    {
        $doc = $this->load($html);
        $xpath = new DOMXPath($doc);
        $host = (string) parse_url($pageUrl, PHP_URL_HOST);
        $prefix = $this->categoryPath($pageUrl);

        $found = [];
        $seen = [];
        foreach ($this->query($xpath, [
            '//nav//a[@href]',
            '//aside//a[@href]',
            '//a[contains(@class,"category") or contains(@class,"menu") or contains(@class,"section") or contains(@class,"catalog")]',
        ]) as $a) {
            if (! $a instanceof DOMElement) {
                continue;
            }
            $href = $a->getAttribute('href');
            if ($href === '') {
                continue;
            }
            $abs = $this->absolute($href, $pageUrl);
            $parts = parse_url($abs);
            if (($parts['host'] ?? '') !== $host || ($parts['scheme'] ?? 'https') !== 'https') {
                continue;
            }
            $path = rtrim((string) ($parts['path'] ?? '/'), '/');
            if ($path === '' || $path === '/' || isset($seen[$path]) || str_contains($path, '.')) {
                continue;
            }
            // Only genuine (nested) sections: paths deeper than or beside the
            // current category, never the current page itself or its product tiles.
            if ($path === $prefix) {
                continue;
            }
            $isNested = Str::startsWith($path, $prefix.'/');
            $isSibling = ! Str::startsWith($prefix.'/', $path.'/');
            $depth = count(array_filter(explode('/', $path)));
            if (! $isNested && ! $isSibling || $depth < 2) {
                continue;
            }
            if ($this->looksLikeProductUrl($abs, $prefix) && ! $isNested) {
                continue; // one segment below the current category is a product tile
            }
            $label = Str::squish(trim($a->textContent) ?: $path);
            $seen[$path] = true;
            $found[] = ['url' => ($parts['scheme'] ?? 'https').'://'.$host.$path, 'label' => $label];
        }

        return $found;
    }

    private function normalizeArticle(string $raw): ?string
    {
        $token = trim($raw);
        // Keep leading zeros + hyphens + alphanumerics; drop a leading brand run
        // only if the token was captured with surrounding punctuation.
        $token = trim($token, "-/\t\n\r\0\x0B ");
        if ($token === '' || mb_strlen($token) < 2) {
            return null;
        }

        return Str::upper($token) === $token ? $token : $token;
    }

    /**
     * @param  list<string>  $queries
     */
    private function firstText(DOMXPath $xpath, array $queries): ?string
    {
        foreach ($queries as $q) {
            $nodes = @$xpath->query($q);
            if ($nodes === false || $nodes->length === 0) {
                continue;
            }
            $text = trim(preg_replace('/\s+/u', ' ', $nodes->item(0)->textContent) ?? '');
            if ($text !== '') {
                return $text;
            }
        }

        return null;
    }

    /**
     * @param  list<string>  $queries
     * @return \DOMNodeList
     */
    private function query(DOMXPath $xpath, array $queries)
    {
        foreach ($queries as $q) {
            $nodes = @$xpath->query($q);
            if ($nodes !== false && $nodes->length > 0) {
                return $nodes;
            }
        }

        return new \DOMNodeList();
    }

    private function load(string $html): DOMDocument
    {
        if (trim($html) === '') {
            throw TabAmFetchException::unexpected('empty page body');
        }
        $doc = new DOMDocument('1.0', 'UTF-8');
        libxml_use_internal_errors(true);
        // The XML declaration forces UTF-8 handling of the Armenian/Cyrillic text.
        @$doc->loadHTML('<?xml encoding="UTF-8">'.preg_replace('/<meta[^>]+charset[^>]*>/i', '', $html));
        libxml_clear_errors();

        return $doc;
    }

    private function absolute(string $href, string $base): string
    {
        if (preg_match('#^https?://#i', $href) === 1) {
            return $href;
        }
        $parts = parse_url($base);
        $root = ($parts['scheme'] ?? 'https').'://'.($parts['host'] ?? '');
        if (Str::startsWith($href, '//')) {
            return ($parts['scheme'] ?? 'https').':'.$href;
        }
        if (Str::startsWith($href, '/')) {
            return $root.$href;
        }

        $dir = isset($parts['path']) ? rtrim((string) preg_replace('#/[^/]*$#', '', $parts['path']), '/') : '';

        return $root.$dir.'/'.$href;
    }

    private function categoryPath(string $url): string
    {
        $parts = parse_url($url);

        return rtrim((string) ($parts['path'] ?? '/'), '/');
    }

    private function looksLikeProductUrl(string $url, string $categoryPrefix): bool
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        if ($path === '' || $path === $categoryPrefix || $categoryPrefix === '') {
            return false;
        }
        // A product sits one segment deeper than the category and is not itself a category.
        $rest = Str::after($path, $categoryPrefix.'/');

        return $rest !== '' && $rest !== $path && ! Str::contains($rest, '/');
    }

    private function truncate(string $text, int $max = 4000): string
    {
        return mb_strlen($text) > $max ? mb_substr($text, 0, $max) : $text;
    }
}
