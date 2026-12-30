<?php

namespace App\Services\Import;

use App\Domain\Money;
use App\Models\Category;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\TabamSeen;
use App\Services\Catalog\ProductImporter;
use App\Support\MoneyParser;
use Illuminate\Support\Str;

/**
 * Builds reviewed candidate rows from a TAB.am category run (source ingestion).
 *
 * This is the read/plan half of the pipeline: it walks the category listing in
 * displayed order, extracts the manufacturer article (never the TAB ԿODE, never
 * the slug), deduplicates across the catalog AND prior runs, resolves the visible
 * discounted cost and the +40% selling price with the server money authority, and
 * stops at `batch_size` eligible NEW SKUs (or the end of results). Skipped,
 * held-for-review and unresolved items are recorded separately so the operator
 * sees the whole picture, and a partial batch leaves its review tail pending for
 * the next run via {@see TabamSeen}.
 *
 * It makes NO catalog writes — approval is a separate, create-only step.
 */
final class TabAmIngestService
{
    public function __construct(
        private readonly TabAmFetchGuard $guard,
        private readonly TabAmExtractor $extractor,
        private readonly ProductImporter $importer,
    ) {}

    /**
     * Scan one category URL and append normalized rows to the import, resuming
     * from the stored cursor. Returns per-run counts for the summary.
     *
     * @return array{eligible: int, skipped: int, held: int, pages: int, exhausted: bool, stop_reason: string|null}
     */
    public function run(ProductImport $import): array
    {
        $cfg = (array) config('lumex.catalog.tabam');
        $batch = max(1, (int) ($cfg['batch_size'] ?? 10));
        $markup = (int) ($cfg['markup_percent'] ?? 40);
        $maxPages = max(1, (int) ($cfg['max_pages_per_run'] ?? 12));

        $state = (array) ($import->source_state ?? []);
        $startCursor = (int) ($state['cursor'] ?? 0);          // global card index already consumed
        $processed = array_flip(array_map('strval', (array) ($state['processed'] ?? [])));
        $categoryHint = isset($state['category_id']) ? (int) $state['category_id'] : null;

        $seen = [];       // this-run url dedup
        $cards = [];      // ordered, deduped across pages
        $pageUrl = (string) $import->source_url;
        $pages = 0;
        $exhausted = false;
        $stopReason = null;

        // Walk pages collecting unique cards until we have enough candidates that
        // could plausibly yield `batch` eligible SKUs, or the listing runs out.
        while ($pages < $maxPages) {
            try {
                $html = $this->guard->fetchHtml($pageUrl);
                $pageCards = $this->extractor->parseListing($html, $pageUrl);
            } catch (\App\Exceptions\TabAmFetchException $e) {
                $stopReason = $e->getMessage();
                $exhausted = $pages > 0;
                break;
            }

            $pages++;
            foreach ($pageCards as $card) {
                if (isset($seen[$card['url']]) || isset($processed[$card['url']])) {
                    continue;
                }
                $seen[$card['url']] = true;
                $cards[] = $card;
            }

            // Rough early-exit: collected comfortably more than the batch target.
            if (count($cards) - $startCursor >= $batch * 3) {
                break;
            }

            $next = $this->nextPageUrl($pageUrl, $pages);
            if ($next === null) {
                $exhausted = true;
                break;
            }
            $pageUrl = $next;
        }

        $eligible = $skipped = $held = 0;
        $rowNumber = (int) ($import->rows()->max('row_number') ?: 0);
        $processedUrls = array_keys($processed);

        foreach (array_slice($cards, $startCursor) as $card) {
            $processedUrls[] = $card['url'];
            $article = $this->extractor->extractArticle($card['title']);

            // No resolvable manufacturer article → hold for review, never guess a SKU.
            if ($article === null) {
                $this->persist($import, ++$rowNumber, $card, null, 'needs_review', null, null, $markup, $categoryHint, ['reason' => 'missing_article']);
                $this->markSeen($card['url'], null, $card['tab_code'], 'unresolved', $import->id);
                $held++;

                continue;
            }

            $dup = $this->importer->duplicateTarget($article);

            // Already in the catalog (product or variant, archived included) → skip;
            // never touch its price/stock/images/publication state (§10).
            if ($dup !== null) {
                $this->persist($import, ++$rowNumber, $card, $article, 'skipped_match', null, null, $markup, $categoryHint, ['matched_kind' => $dup['kind'], 'matched_id' => $dup['id'], 'archived' => $dup['archived']]);
                $this->markSeen($card['url'], $article, $card['tab_code'], 'match', $import->id);
                $skipped++;

                continue;
            }

            // Cross-run dedup: something we already created/held under this source.
            if (TabamSeen::query()->where('source_url', $card['url'])->whereIn('state', ['created', 'match'])->exists()) {
                $skipped++;
                $processedUrls[] = $card['url'];

                continue;
            }

            // Enrich with the detail page for an eligible candidate (bounded).
            $detail = [];
            try {
                $detail = $this->extractor->parseDetail($this->guard->fetchHtml($card['url']), $card['url']);
            } catch (\App\Exceptions\TabAmFetchException) {
                // Detail unavailable → still offer a preview row, flagged, without descriptions/media.
                $detail = ['description_hy' => null, 'description_ru' => null, 'brand' => null, 'images' => [], 'attributes' => []];
            }

            $brand = $detail['brand'] ?? null;
            $this->persist($import, ++$rowNumber, $card, $article, 'eligible', $brand, $detail, $markup, $categoryHint, []);
            $this->markSeen($card['url'], $article, $card['tab_code'], 'unresolved', $import->id); // pending approval
            $eligible++;

            if ($eligible >= $batch) {
                break;
            }
        }

        if ($stopReason === null && $eligible === 0 && $skipped === 0 && $held === 0 && $pages > 0 && $cards === []) {
            $stopReason = 'no products found in the listing';
        }

        $import->forceFill([
            'total_rows' => (int) $import->rows()->count(),
            'source_state' => [
                'cursor' => $startCursor + count(array_slice($cards, $startCursor)),
                'processed' => array_values(array_unique($processedUrls)),
                'exhausted' => $exhausted,
                'last_run_pages' => $pages,
            ],
        ])->save();

        return [
            'eligible' => $eligible,
            'skipped' => $skipped,
            'held' => $held,
            'pages' => $pages,
            'exhausted' => $exhausted,
            'stop_reason' => $stopReason,
        ];
    }

    /**
     * Persist one normalized row. The payload mirrors the file importer's shape
     * (fields + attributes) plus a TAB meta block the approval action consumes.
     *
     * @param  array<string, mixed>|null  $detail
     * @param  array<string, mixed>  $note
     */
    private function persist(
        ProductImport $import,
        int $rowNumber,
        array $card,
        ?string $article,
        string $reviewState,
        ?string $brand,
        ?array $detail,
        int $markup,
        ?int $categoryHint,
        array $note,
    ): void {
        $title = (string) $card['title'];
        $color = $article !== null ? $this->extractor->extractColor($title) : null;
        $costMajor = $card['price_major'] ?? null;

        $fields = [
            'sku' => (string) ($article ?? ''),
            'name_hy' => $title,
            'name_ru' => $title,
            'manufacturerModel' => (string) ($article ?? ''),
            'category' => $categoryHint !== null ? (string) $categoryHint : null,
            'category_id' => $categoryHint,
            'brand' => $brand,
            'sourceUrl' => $card['url'],
        ];
        $meta = [
            'tab_code' => $card['tab_code'],
            'parent_sku' => null, // confirmed only at approval; never prefix-inferred
            'color_hy' => $color,
            'color_ru' => $color,
            'source_position' => $rowNumber,
            'tab_list_amd' => $costMajor,
            'images' => $detail['images'] ?? [],
            'description_hy' => $detail['description_hy'] ?? null,
            'description_ru' => $detail['description_ru'] ?? null,
            'note' => $note,
        ];

        // Prices are only proposed when we have a trustworthy discounted cost and
        // the row is otherwise eligible; otherwise it stays for manual entry.
        if ($reviewState === 'eligible' && $costMajor !== null && $costMajor !== '') {
            $costMinor = MoneyParser::toMinor($costMajor);
            if ($costMinor !== null && $costMinor > 0) {
                $costMoney = Money::fromMinorUnits($costMinor);
                $priceMoney = $costMoney->add($costMoney->percentOf($markup * 100));
                $fields['costPrice'] = $costMoney->toString();
                $fields['price'] = $priceMoney->toString();
                $meta['markup_percent'] = $markup;
                $meta['raw_price'] = $priceMoney->toString();
            } else {
                $meta['note']['price'] = 'unrepresentable_cost';
            }
        }

        if ($detail !== null && ! empty($detail['description_hy'])) {
            $fields['name_hy'] = $title;
            $fields['description_hy'] = $detail['description_hy'];
            $fields['description_ru'] = $detail['description_ru'] ?? $detail['description_hy'];
        }

        ProductImportRow::query()->create([
            'product_import_id' => $import->id,
            'row_number' => $rowNumber,
            'sku' => $article !== '' ? $article : null,
            'source_ref' => $card['url'],
            'tab_code' => $card['tab_code'],
            'parent_sku' => null,
            'review_state' => $reviewState,
            'status' => 'pending',
            'payload' => ['fields' => array_filter($fields, static fn ($v) => $v !== null && $v !== ''), 'attributes' => [], 'meta' => $meta],
        ]);
    }

    private function markSeen(string $url, ?string $article, ?string $tabCode, string $state, int $importId): void
    {
        TabamSeen::query()->updateOrCreate(
            ['source_url' => $url],
            ['source_ref' => $url, 'sku' => $article, 'tab_code' => $tabCode, 'state' => $state, 'product_import_id' => $importId],
        );
    }

    /**
     * Best-effort pagination: TAB-style numeric page parameter. Returns null when
     * a page would repeat or exceed the ceiling so the walk terminates cleanly.
     */
    private function nextPageUrl(string $current, int $completedPages): ?string
    {
        $next = $completedPages + 1;
        $base = (string) parse_url($current, PHP_URL_PATH);
        if ($base === '') {
            return null;
        }
        $root = (string) parse_url($current, PHP_URL_HOST);
        $existing = (string) (parse_url($current, PHP_URL_QUERY) ?? '');
        // If we are already on an explicit page beyond the ceiling, stop.
        if (preg_match('/(?:^|&)page=(\d+)/', $existing, $m) === 1 && (int) $m[1] >= $next - 1) {
            // fall through to build the next page URL
        }

        $query = preg_replace('/(?:^|&)page=\d+/', '', $existing) ?: '';
        $query = ltrim((string) $query, '&');
        $sep = $query === '' ? '' : '&';

        return 'https://'.$root.$base.($query !== '' ? '?'.$query.$sep : '?').'page='.$next;
    }
}
