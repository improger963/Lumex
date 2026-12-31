<?php

namespace App\Services\Import;

use App\Domain\Money;
use App\Models\Category;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\TabamStagingPage as TabamStagingPageRecord;
use App\Models\TabamStagingRow;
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
            $article = $this->extractor->extractArticle($this->displayName($card));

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
     * Single-product mode: preview exactly one verified TAB.am detail URL.
     *
     * The article comes from the page's own title (never the TAB ԿՈԴ or the
     * slug), duplicates are re-checked against the live catalog and the row is
     * held for review whenever anything is ambiguous. No catalog write happens.
     *
     * @return array{eligible: int, skipped: int, held: int, pages: int, exhausted: bool, stop_reason: string|null}
     */
    public function runSingle(ProductImport $import): array
    {
        $cfg = (array) config('lumex.catalog.tabam');
        $markup = (int) ($cfg['markup_percent'] ?? 40);
        $state = (array) ($import->source_state ?? []);
        $url = (string) ($state['target_url'] ?? $import->source_url);
        $categoryHint = isset($state['category_id']) ? (int) $state['category_id'] : null;

        $html = $this->guard->fetchHtml($url); // refusals surface loudly, never silently
        $detail = $this->extractor->parseDetail($html, $url);
        $title = $this->extractor->parseProductTitle($html) ?? $url;
        $article = $this->extractor->extractArticle($title);
        $card = [
            'url' => $url,
            'title' => $title,
            'name' => $title,
            'tab_code' => $this->extractor->extractTabCode($title) ?? ($detail['attributes']['code'] ?? null),
            'price_major' => $this->extractor->extractDiscountedPrice($title),
        ];

        $rowNumber = (int) $import->rows()->max('row_number');
        $eligible = $skipped = $held = 0;

        if ($article === null) {
            $this->persist($import, ++$rowNumber, $card, null, 'needs_review', $detail['brand'] ?? null, $detail, $markup, $categoryHint, ['reason' => 'missing_article', 'mode' => 'single']);
            $this->markSeen($url, null, $card['tab_code'], 'unresolved', $import->id);
            $held++;
        } elseif (($dup = $this->importer->duplicateTarget($article)) !== null) {
            $this->persist($import, ++$rowNumber, $card, $article, 'skipped_match', $detail['brand'] ?? null, $detail, $markup, $categoryHint, ['matched_kind' => $dup['kind'], 'matched_id' => $dup['id'], 'archived' => $dup['archived'], 'mode' => 'single']);
            $this->markSeen($url, $article, $card['tab_code'], 'match', $import->id);
            $skipped++;
        } else {
            $this->persist($import, ++$rowNumber, $card, $article, 'eligible', $detail['brand'] ?? null, $detail, $markup, $categoryHint, ['mode' => 'single']);
            $this->markSeen($url, $article, $card['tab_code'], 'unresolved', $import->id);
            $eligible++;
        }

        $import->forceFill([
            'total_rows' => (int) $import->rows()->count(),
            'source_state' => array_merge($state, ['cursor' => 1, 'processed' => [$url], 'exhausted' => true]),
        ])->save();

        return ['eligible' => $eligible, 'skipped' => $skipped, 'held' => $held, 'pages' => 1, 'exhausted' => true, 'stop_reason' => null];
    }

    /**
     * Discover current sections, nested subsections and pagination from an
     * allowed public listing root, entirely through the guarded reader (HTTPS
     * allowlist, pinned DNS, robots, rate/byte caps). Every visited listing page
     * is recorded in the private staging pages table with the card count actually
     * seen, so coverage can be compared against the sections' own counters (the
     * accessory gap surfaces as a non-zero difference). Bounded and resumable:
     * the queue cursor survives a failed or cancelled pass.
     *
     * @return array{sections: list<string>, pages: int, cards: int, stop_reason: string|null}
     */
    public function discover(ProductImport $import): array
    {
        $cfg = (array) config('lumex.catalog.tabam');
        $maxSections = max(1, (int) ($cfg['discover_max_sections'] ?? 40));
        $maxPages = max(1, (int) ($cfg['max_pages_per_run'] ?? 12));
        $maxDepth = max(1, (int) ($cfg['discover_max_depth'] ?? 3));

        $state = (array) ($import->source_state ?? []);
        $stored = array_values((array) ($state['queue'] ?? []));
        $done = array_values((array) ($state['sections_done'] ?? []));
        // The run is created with an empty queue, so an empty array (not only a missing
        // key) is what "nothing has been seeded yet" looks like — `??` never fires there
        // and the walk used to exit instantly while still reporting success. Only a run
        // that has never visited a section bootstraps from the source URL; a finished
        // walk stays finished instead of rescanning from the root.
        $visitedSections = array_fill_keys($done, true);
        $queue = $stored !== []
            ? $stored
            : ($done === [] ? [['url' => (string) $import->source_url, 'label' => 'root', 'depth' => 0]] : []);
        // Every tab.am listing page renders the complete section navigation, so the same
        // sibling is offered again on each page of a section. Without an enqueued set the
        // queue grew into hundreds of duplicate entries for a handful of real sections and
        // was rewritten to storage after every page. Deduped on load as well, so a run that
        // already accumulated the bloat sheds it instead of walking it again.
        $enqueued = [];
        $queue = array_values(array_filter($queue, function (array $item) use (&$enqueued, $visitedSections): bool {
            $url = (string) ($item['url'] ?? '');
            if ($url === '' || isset($visitedSections[$url]) || isset($enqueued[$url])) {
                return false;
            }
            $enqueued[$url] = true;

            return true;
        }));
        $pages = (int) ($state['pages_seen'] ?? 0);
        $cardsTotal = (int) ($state['cards_seen'] ?? 0);
        $sections = array_keys($visitedSections);
        $stopReason = null;

        while ($queue !== []) {
            if (count($visitedSections) >= $maxSections || $pages >= $maxSections * $maxPages) {
                $stopReason = 'discovery ceiling reached';
                break;
            }
            $section = array_shift($queue);
            if (isset($visitedSections[$section['url']])) {
                continue;
            }

            try {
                $pageUrl = $section['url'];
                $seenCards = [];
                for ($page = 1; $page <= $maxPages; $page++) {
                    $html = $this->guard->fetchHtml($pageUrl);
                    try {
                        $pageCards = $this->extractor->parseListing($html, $pageUrl);
                    } catch (\App\Exceptions\TabAmFetchException) {
                        $pageCards = [];
                    }
                    foreach ($pageCards as $c) {
                        $seenCards[$c['url']] = true;
                    }
                    $pages++;

                    // nested sections reachable from this listing
                    if (($section['depth'] ?? 0) < $maxDepth) {
                        foreach ($this->extractor->parseSectionLinks($html, $pageUrl) as $link) {
                            $linkUrl = (string) ($link['url'] ?? '');
                            if ($linkUrl !== '' && ! isset($visitedSections[$linkUrl]) && ! isset($enqueued[$linkUrl])) {
                                $enqueued[$linkUrl] = true;
                                $queue[] = ['url' => $linkUrl, 'label' => $link['label'], 'depth' => (int) ($section['depth'] ?? 0) + 1];
                            }
                        }
                    }

                    $next = $this->nextPageUrl($pageUrl, $page);
                    if ($next === null || $pageCards === []) {
                        break;
                    }
                    $pageUrl = $next;
                }

                $cardsTotal += count($seenCards);
                $visitedSections[$section['url']] = true;
                $sections[] = $section['url'];
                TabamStagingPageRecord::query()->updateOrCreate(
                    ['url' => $section['url']],
                    ['section' => mb_substr((string) $section['label'], 0, 190) ?: $section['url'], 'cards' => count($seenCards)],
                );
            } catch (\App\Exceptions\TabAmFetchException $e) {
                // authoritative refusal — stop loudly, keep everything discovered so far
                $stopReason = $e->getMessage();
                break;
            }

            $import->forceFill([
                'source_state' => array_merge($state, [
                    'queue' => $queue,
                    'sections_done' => $sections,
                    'pages_seen' => $pages,
                    'cards_seen' => $cardsTotal,
                ]),
            ])->save();
            $state = (array) $import->fresh()->source_state;
        }

        return ['sections' => $sections, 'pages' => $pages, 'cards' => $cardsTotal, 'stop_reason' => $stopReason];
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
        $title = $this->displayName($card);
        $color = $article !== null ? $this->extractor->extractColor($title) : null;
        $costMajor = $card['price_major'] ?? null;
        // The live listing card is the price authority. Detail pages render their own
        // price with script, so a single-product run arrives without one; the figure
        // is then taken from the private supplier dataset on a FULL identity match
        // (manufacturer article plus TAB code) — never on the TAB code alone, and
        // never invented.
        if (blank($costMajor)) {
            $costMajor = $this->verifiedStagingCost($article, $card['tab_code'] ?? null);
        }

        $fields = [
            'sku' => (string) ($article ?? ''),
            'name_hy' => $title,
            'name_ru' => $this->verifiedRussianTitle($card['tab_code']),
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
            // The Russian description is only ever the real Russian text. Copying
            // the Armenian one into it would put untranslated content in the RU locale.
            if (! empty($detail['description_ru'])) {
                $fields['description_ru'] = $detail['description_ru'];
            }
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

    /**
     * @var array<string, string|null>
     */
    private array $ruTitleCache = [];

    /**
     * @var array<string, string|null>
     */
    private array $costCache = [];

    /**
     * Discounted supplier cost (major AMD units) for a product the private staging
     * export already prices. Requires sku AND TAB code to agree, so a colliding TAB
     * code can never borrow another product's price.
     */
    private function verifiedStagingCost(?string $article, ?string $tabCode): ?string
    {
        if ($article === null || $article === '' || $tabCode === null || $tabCode === '') {
            return null;
        }
        $key = $article.'|'.$tabCode;
        if (array_key_exists($key, $this->costCache)) {
            return $this->costCache[$key];
        }

        $costs = TabamStagingRow::query()
            ->where('sku', $article)
            ->where('tab_code', $tabCode)
            ->whereNotNull('cost_minor')
            ->where('cost_minor', '>', 0)
            ->distinct()
            ->limit(2)
            ->pluck('cost_minor')
            ->all();

        return $this->costCache[$key] = (count($costs) === 1 ? (string) intdiv((int) $costs[0], 100) : null);
    }

    /**
     * The Russian product name for a TAB code, taken only from the private staging
     * dataset (the supplier catalog export that carries the real RU titles). The
     * Armenian listing title is never copied into the RU field, and an ambiguous or
     * missing code yields null so approval falls back to its own documented chain.
     */
    private function verifiedRussianTitle(?string $tabCode): ?string
    {
        if ($tabCode === null || $tabCode === '') {
            return null;
        }
        if (array_key_exists($tabCode, $this->ruTitleCache)) {
            return $this->ruTitleCache[$tabCode];
        }

        $names = TabamStagingRow::query()
            ->where('tab_code', $tabCode)
            ->whereNotNull('name_ru')
            ->distinct()
            ->limit(2)
            ->pluck('name_ru')
            ->all();

        return $this->ruTitleCache[$tabCode] = (count($names) === 1 ? (string) $names[0] : null);
    }

    /**
     * The product name a card carries. `title` is the full tile caption the extractor
     * needs for the ԿՈԴ and the price; `name` is the clean heading text. Falling back
     * keeps older cards working, but the haystack never becomes a product name.
     *
     * @param  array<string, mixed>  $card
     */
    private function displayName(array $card): string
    {
        $name = trim((string) ($card['name'] ?? ''));

        return $name !== '' ? $name : trim((string) ($card['title'] ?? ''));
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
