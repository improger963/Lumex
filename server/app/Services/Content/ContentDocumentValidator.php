<?php

namespace App\Services\Content;

use App\Enums\ContentKind;
use App\Exceptions\ApiException;
use Illuminate\Support\Carbon;

/**
 * Server-side gate for CMS payloads (V9 §1).
 *
 * The frontend already refuses unsafe input (client/src/lib/richText.ts), but a
 * browser-side sanitizer is not a security boundary: any client can POST
 * whatever it likes. Rather than store a payload the renderer must defend
 * against forever, the server REJECTS it here with 422 CONTENT_INVALID. The
 * rules are the exact mirror of the client's, so a legitimate save can never
 * fail here that succeeds there:
 *
 *   - rich text is a structured AST, never HTML; unknown node types are refused
 *   - link targets must pass the same allowlist as `isAllowedUrl`
 *   - size, depth and per-string length caps keep a document renderable
 *   - control characters are stripped with the client's identical rule, so what
 *     is stored is what the editor already displays (this is the ONLY rewriting
 *     performed: authored copy itself is never altered, DATABASE_CONVENTIONS 10)
 *
 * Structural checks mirror `isValidContentData` in client/src/lib/contentRules.ts
 * and go no further: authored documents stay JSON, and inventing a stricter
 * schema than the editor produces would only break saving.
 */
final class ContentDocumentValidator
{
    /** Serialized payload ceiling (DB row, response body and cache entry all carry it). */
    public const MAX_JSON_BYTES = 262_144;

    public const MAX_DEPTH = 12;

    public const MAX_TEXT_LENGTH = 20_000;

    /** Protocols permitted for user-authored links -- the client allowlist verbatim. */
    public const ALLOWED_PROTOCOLS = ['http', 'https', 'tel', 'mailto'];

    private const BLOCK_TYPES = ['paragraph', 'heading', 'list', 'image', 'break'];

    private const LOCALE_KEYS = ['hy', 'ru'];

    private const DAILY_OFFER_MODES = ['manual', 'auto', 'hidden'];

    /** Control characters except tab/LF/CR -- the client sanitizer strips the same set. */
    private const CONTROL_CHARS = '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/';

    /** Keys whose string value must be a renderable link. */
    private const URL_KEY = '/(url|href|link|uri)$/i';

    /** Keys whose string value must be an ISO-8601 instant. */
    private const DATE_KEY = '/At$/';

    private const DATE_PATTERN = '/^\d{4}-\d{2}-\d{2}'
        .'([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?)?$/';

    /**
     * @param  array<array-key, mixed>  $data
     * @param  string|null  $slug  the record slug, for page identity checks
     * @return array<array-key, mixed> normalized payload, safe to persist
     *
     * @throws ApiException 422 CONTENT_INVALID with a per-path field map
     */
    public function assertValid(ContentKind $kind, array $data, ?string $slug = null): array
    {
        $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

        if ($encoded === false) {
            throw $this->failed(['data' => 'Content payload is not valid JSON']);
        }

        if (strlen($encoded) > self::MAX_JSON_BYTES) {
            throw $this->failed([
                'data' => 'Content payload exceeds the '.(int) (self::MAX_JSON_BYTES / 1024).' KB limit',
            ]);
        }

        /** @var array<string, string> $errors */
        $errors = [];
        $clean = $this->walk($data, 'data', null, 0, $errors);
        $this->assertKindShape($kind, $clean, $errors);

        if ($kind === ContentKind::Page) {
            $this->assertPageShape($clean, $slug, $errors);
        }

        if ($kind === ContentKind::Seo) {
            $seen = [];
            $overrides = $clean['overrides'] ?? [];
            if (! is_array($overrides) || ! array_is_list($overrides)) {
                $errors['data.overrides'] = 'Expected a list of pathname overrides';
                $overrides = [];
            }
            $hreflang = $clean['hreflang'] ?? [];
            if (! is_array($hreflang)) {
                $errors['data.hreflang'] = 'Expected language tags keyed by locale';
                $hreflang = [];
            }
            foreach ($overrides as $index => $override) {
                $path = is_array($override) ? ($override['path'] ?? null) : null;
                if (! is_string($path) || ! self::isSeoOverridePath($path)) {
                    $errors["data.overrides[{$index}].path"] = 'Use an absolute storefront pathname without a query, fragment or trailing slash';
                } elseif (isset($seen[$path])) {
                    $errors["data.overrides[{$index}].path"] = 'An override already exists for this pathname';
                } else {
                    $seen[$path] = true;
                }
            }
            foreach (['hy', 'ru'] as $locale) {
                $tag = $hreflang[$locale] ?? '';
                if (! is_string($tag) || ($tag !== '' && preg_match('/^'.$locale.'(?:-[a-zA-Z0-9]+)*$/', $tag) !== 1)) {
                    $errors["data.hreflang.{$locale}"] = 'Use a matching language tag or leave it empty';
                }
            }
        }
        if ($kind === ContentKind::Banners) {
            foreach (is_array($clean['items'] ?? null) ? $clean['items'] : [] as $index => $item) {
                if (! is_array($item) || (array_key_exists('placement', $item)
                    && ! in_array($item['placement'], ['home', 'catalog', 'category', 'cart', 'checkout'], true))) {
                    $errors["data.items[{$index}].placement"] = 'Choose a supported storefront placement';

                    continue;
                }
                if (! empty($item['startsAt']) && ! empty($item['endsAt'])) {
                    try {
                        if (Carbon::parse($item['endsAt'])->lte(Carbon::parse($item['startsAt']))) {
                            $errors["data.items[{$index}].endsAt"] = 'End must be after start';
                        }
                    } catch (\Throwable) {
                        $errors["data.items[{$index}].endsAt"] = 'Use a valid schedule window';
                    }
                }
            }
        }

        if ($errors !== []) {
            throw $this->failed($errors);
        }

        return $clean;
    }

    /**
     * Mirror of `isAllowedUrl` in client/src/lib/richText.ts. Internal paths,
     * fragments and query-only links are always fine; absolute links need an
     * allowlisted scheme; protocol-relative `//host` is refused because a browser
     * silently resolves it off-site.
     */
    public static function isAllowedUrl(string $url): bool
    {
        $value = trim($url);

        if ($value === '') {
            return false;
        }

        if (str_starts_with($value, '#') || str_starts_with($value, '?')) {
            return true;
        }

        if (str_starts_with($value, '/')) {
            return ! str_starts_with($value, '//');
        }

        if (preg_match(self::CONTROL_CHARS, $value) === 1) {
            return false;
        }

        // A schemeless "example.com" is refused rather than guessed at: the
        // browser would treat it as a relative path and dead-link the campaign.
        if (preg_match('/^[a-zA-Z][a-zA-Z0-9+.\-]*:/', $value) !== 1) {
            return false;
        }

        $scheme = parse_url($value, PHP_URL_SCHEME);

        return is_string($scheme)
            && in_array(strtolower($scheme), self::ALLOWED_PROTOCOLS, true);
    }

    // ------------------------------------------------------------- traversal

    /**
     * @param  array<array-key, mixed>  $value
     * @param  array<string, string>  $errors
     * @return array<array-key, mixed>
     */
    private function walk(mixed $value, string $path, ?string $key, int $depth, array &$errors): mixed
    {
        if ($depth > self::MAX_DEPTH) {
            $errors[$path] = 'Content nesting exceeds the supported depth';

            return $value;
        }

        if (is_string($value)) {
            return $this->walkScalar($value, $path, $key, $errors);
        }

        if (is_float($value) || is_int($value)) {
            return $value;
        }

        if (! is_array($value)) {
            return $value;
        }

        if (array_is_list($value)) {
            if ($this->looksLikeRichText($value)) {
                return $this->walkRichText($value, $path, $depth, $errors);
            }

            $out = [];
            foreach ($value as $index => $item) {
                $out[] = $this->walk($item, "{$path}[{$index}]", null, $depth + 1, $errors);
            }

            return $out;
        }

        if ($this->looksLikeLocalizedString($value)) {
            /** @var array<string, string> $value */
            return $value;
        }

        $out = [];
        foreach ($value as $childKey => $child) {
            $name = (string) $childKey;
            $out[$name] = $this->walk(
                $child,
                $path === '' ? $name : "{$path}.{$name}",
                $name,
                $depth + 1,
                $errors,
            );
        }

        return $out;
    }

    private function walkScalar(string $value, string $path, ?string $key, array &$errors): string
    {
        $clean = (string) preg_replace(self::CONTROL_CHARS, '', $value);

        if (mb_strlen($clean) > self::MAX_TEXT_LENGTH) {
            $errors[$path] = 'Text is longer than '.self::MAX_TEXT_LENGTH.' characters';
        }

        if ($key === null) {
            return $clean;
        }

        if ($clean === '') {
            return $clean;
        }

        if (preg_match(self::URL_KEY, $key) === 1 && ! self::isAllowedUrl($clean)) {
            $errors[$path] = 'Link target uses a protocol that cannot be rendered';
        }

        if (preg_match(self::DATE_KEY, $key) === 1 && preg_match(self::DATE_PATTERN, $clean) !== 1) {
            $errors[$path] = 'Expected an ISO-8601 date or datetime';
        }

        return $clean;
    }

    /**
     * @param  array<array-key, mixed>  $value
     */
    private function looksLikeLocalizedString(array $value): bool
    {
        if ($value === []) {
            return false;
        }

        foreach ($value as $key => $item) {
            if (! is_string($key) || ! in_array($key, self::LOCALE_KEYS, true) || ! is_string($item)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  array<array-key, mixed>  $value
     */
    private function looksLikeRichText(array $value): bool
    {
        if ($value === [] || ! array_is_list($value)) {
            return false;
        }

        foreach ($value as $node) {
            if (! is_array($node) || ! isset($node['type']) || ! is_string($node['type'])) {
                return false;
            }

            if (! in_array($node['type'], self::BLOCK_TYPES, true)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  list<mixed>  $nodes
     * @param  array<string, string>  $errors
     * @return list<array<string, mixed>>
     */
    private function walkRichText(array $nodes, string $path, int $depth, array &$errors): array
    {
        $out = [];

        foreach (array_values($nodes) as $index => $node) {
            $at = "{$path}[{$index}]";

            if (! is_array($node) || ! isset($node['type']) || ! is_string($node['type'])) {
                $errors[$at] = 'Rich-text node is missing a block type';

                continue;
            }

            match ($node['type']) {
                'paragraph' => $out[] = [
                    'type' => 'paragraph',
                    'children' => $this->walkInlines($node['children'] ?? null, "{$at}.children", $depth, $errors),
                ],
                'heading' => $out[] = $this->walkHeading($node, $at, $depth, $errors),
                'list' => $out[] = $this->walkList($node, $at, $depth, $errors),
                'image' => $out[] = $this->walkImage($node, $at, $depth, $errors),
                'break' => $out[] = ['type' => 'break'],
                default => $errors[$at] = 'Unsupported rich-text block type',
            };
        }

        return $out;
    }

    /**
     * @param  array<array-key, mixed>  $node
     * @param  array<string, string>  $errors
     * @return array<string, mixed>
     */
    private function walkHeading(array $node, string $path, int $depth, array &$errors): array
    {
        $level = $node['level'] ?? 2;

        if (! is_int($level) || $level < 1 || $level > 3) {
            $errors["{$path}.level"] = 'Heading level must be 1, 2 or 3';
            $level = 2;
        }

        return [
            'type' => 'heading',
            'level' => $level,
            'children' => $this->walkInlines($node['children'] ?? null, "{$path}.children", $depth, $errors),
        ];
    }

    /**
     * @param  array<array-key, mixed>  $node
     * @param  array<string, string>  $errors
     * @return array<string, mixed>
     */
    private function walkList(array $node, string $path, int $depth, array &$errors): array
    {
        $items = $node['items'] ?? [];

        if (! is_array($items) || ! array_is_list($items)) {
            $errors["{$path}.items"] = 'A list needs a list of items';
            $items = [];
        }

        $rows = [];
        foreach (array_values($items) as $index => $item) {
            $rows[] = $this->walkInlines($item, "{$path}.items[{$index}]", $depth, $errors);
        }

        return [
            'type' => 'list',
            'ordered' => ($node['ordered'] ?? false) === true,
            'items' => $rows,
        ];
    }

    /**
     * @param  array<array-key, mixed>  $node
     * @param  array<string, string>  $errors
     * @return array<string, mixed>
     */
    private function walkImage(array $node, string $path, int $depth, array &$errors): array
    {
        $mediaId = $node['mediaId'] ?? null;

        if (! is_string($mediaId) || trim($mediaId) === '') {
            $errors["{$path}.mediaId"] = 'An image block must reference a media asset id';

            return ['type' => 'break'];
        }

        $block = ['type' => 'image', 'mediaId' => trim($mediaId)];

        if (isset($node['alt']) && is_string($node['alt'])) {
            $block['alt'] = $this->walkScalar($node['alt'], "{$path}.alt", 'alt', $errors);
        }

        return $block;
    }

    /**
     * @param  array<string, string>  $errors
     * @return list<array<string, mixed>>
     */
    private function walkInlines(mixed $list, string $path, int $depth, array &$errors): array
    {
        if (! is_array($list) || ! array_is_list($list)) {
            if ($list !== null && $list !== []) {
                $errors[$path] = 'Expected a list of inline nodes';
            }

            return [];
        }

        $out = [];

        foreach (array_values($list) as $index => $inline) {
            $at = "{$path}[{$index}]";

            if (! is_array($inline) || ! isset($inline['type']) || ! is_string($inline['type'])) {
                $errors[$at] = 'Inline node is missing a type';

                continue;
            }

            $text = $inline['text'] ?? null;

            if (! is_string($text)) {
                $errors["{$at}.text"] = 'Inline node text must be a string';

                continue;
            }

            $clean = (string) preg_replace(self::CONTROL_CHARS, '', $text);

            if (mb_strlen($clean) > self::MAX_TEXT_LENGTH) {
                $errors["{$at}.text"] = 'Text is longer than '.self::MAX_TEXT_LENGTH.' characters';
            }

            if ($inline['type'] === 'text') {
                $node = ['type' => 'text', 'text' => $clean];

                if (($inline['bold'] ?? false) === true) {
                    $node['bold'] = true;
                }

                if (($inline['italic'] ?? false) === true) {
                    $node['italic'] = true;
                }

                $out[] = $node;

                continue;
            }

            if ($inline['type'] !== 'link') {
                $errors[$at] = 'Unsupported inline node type';

                continue;
            }

            $href = $inline['href'] ?? '';

            if (! is_string($href) || ! self::isAllowedUrl($href)) {
                $errors["{$at}.href"] = 'Link target uses a protocol that cannot be rendered';

                continue;
            }

            $out[] = ['type' => 'link', 'text' => $clean, 'href' => trim($href)];
        }

        return $out;
    }

    // ----------------------------------------------------------- kind shapes

    /**
     * @param  array<array-key, mixed>  $data
     * @param  array<string, string>  $errors
     */
    private function assertKindShape(ContentKind $kind, array $data, array &$errors): void
    {
        $report = function (string $field) use ($data, &$errors): void {
            if (! isset($data[$field]) || ! is_array($data[$field])) {
                $errors[$field] = "Expected a {$field} array";
            }
        };

        switch ($kind) {
            case ContentKind::Home:
                $report('blocks');

                break;
            case ContentKind::Navigation:
                $report('header');

                break;
            case ContentKind::Banners:
            case ContentKind::Benefits:
            case ContentKind::Faq:
                $report('items');

                break;
            case ContentKind::HeroSlides:
                $report('slides');

                break;
            case ContentKind::DailyOffer:
                $mode = $data['mode'] ?? null;

                if (! is_string($mode) || ! in_array($mode, self::DAILY_OFFER_MODES, true)) {
                    $errors['mode'] = 'Daily offer mode must be manual, auto or hidden';
                }

                break;
            case ContentKind::Page:
                if (! isset($data['slug']) || ! is_string($data['slug'])) {
                    $errors['slug'] = 'A page needs a slug';
                }

                break;
            default:
                // siteInfo / announcement / cta / consent / seo are free-form
                // documents; the completeness pass reports missing copy, which is
                // an editorial judgement, not a rejection.
                break;
        }
    }

    /**
     * @param  array<array-key, mixed>  $data
     * @param  array<string, string>  $errors
     */
    private function assertPageShape(array $data, ?string $slug, array &$errors): void
    {
        $stored = $data['slug'] ?? null;

        if (! is_string($stored) || ! $this->isSlug($stored)) {
            $errors['slug'] = 'Slug must be lowercase letters, digits and single hyphens';

            return;
        }

        if ($slug !== null && $stored !== $slug) {
            $errors['slug'] = "Payload slug must match the record key (page:{$slug})";
        }
    }

    public static function isSeoOverridePath(string $value): bool
    {
        return $value === '/' || (strlen($value) <= 500
            && preg_match('#^/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+$#D', $value) === 1);
    }

    public function isSlug(string $value): bool
    {
        return preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/', $value) === 1
            && strlen($value) <= 160;
    }

    /**
     * @param  array<string, string>  $errors
     */
    private function failed(array $errors): ApiException
    {
        return new ApiException(
            statusCode: 422,
            errorCode: 'CONTENT_INVALID',
            message: 'Content payload failed validation',
            details: ['fields' => $errors],
        );
    }
}
