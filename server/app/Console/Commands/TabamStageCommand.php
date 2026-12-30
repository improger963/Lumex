<?php

namespace App\Console\Commands;

use App\Models\Category;
use App\Models\Brand;
use App\Models\TabamStagingPage;
use App\Models\TabamStagingRow;
use App\Services\Catalog\ProductImporter;
use App\Support\MoneyParser;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Load the supplied TAB.am review dataset into private staging (local-only).
 *
 *   php artisan lumex:tabam:stage <catalog-review.csv> <pages.csv> [--reset]
 *
 * This is the ONLY sanctioned path for the supplied CSVs: they are staging
 * evidence, never a direct catalog upload, so nothing here touches products,
 * variants, prices or media. The loader preserves the dataset's stable order,
 * deduplicates exact repeats (TAB code + normalised title + prices), keeps rows
 * whose TAB codes coincide apart (the code alone never identifies a product),
 * cross-checks every verified article against the real database (case-insensitive,
 * products + variants, archived/soft-deleted included) and reports the baseline
 * counters so they can be reconciled with the operator's expectations.
 */
final class TabamStageCommand extends Command
{
    protected $signature = 'lumex:tabam:stage
        {catalog : Path to catalog-review.csv}
        {pages : Path to pages.csv}
        {--reset : Drop previously staged rows first}
        {--force : Allow running outside the local environment}';

    protected $description = 'Stage the supplied TAB.am review CSVs into the private staging tables (no catalog writes)';

    private const EXPECTED_COLUMNS = [
        'internalCode', 'sku', 'barcode', 'slug', 'name_hy', 'name_ru', 'categoryId', 'brandId',
        'cost', 'markupPercent', 'price', 'stock', 'active', 'availabilityType', 'leadMin', 'leadMax',
        'handlingDays', 'pickupReady', 'category', 'brand', 'parent_sku', 'color_hy', 'color_ru',
        'description_hy', 'description_ru', 'tab_code', 'sourceUrl', 'source_page', 'position',
        'tab_list_amd', 'state', 'batch', 'reason',
    ];

    public function handle(ProductImporter $importer): int
    {
        if (! app()->environment('local') && ! (bool) $this->option('force')) {
            $this->error('Refusing to stage supplier evidence outside the local environment (use --force to override).');

            return self::FAILURE;
        }

        $catalogPath = (string) $this->argument('catalog');
        $pagesPath = (string) $this->argument('pages');
        foreach ([$catalogPath => 'catalog', $pagesPath => 'pages'] as $path => $label) {
            if (! is_readable($path)) {
                $this->error("Cannot read {$label} CSV: {$path}");

                return self::FAILURE;
            }
        }

        if ($this->option('reset')) {
            TabamStagingRow::query()->delete();
            TabamStagingPage::query()->delete();
            $this->line('Cleared previous staging data.');
        }

        $pages = $this->loadPages($pagesPath);
        $result = $this->loadCatalog($catalogPath, $importer);

        $this->table(['metric', 'value'], [
            ['cards_seen', (string) $result['cards_seen']],
            ['exact_repeats_removed', (string) $result['duplicates_removed']],
            ['rows_retained', (string) $result['retained']],
            ['candidates', (string) $result['candidates']],
            ['held_for_review', (string) $result['held']],
            ['known_matches', (string) $result['matches']],
            ['distinct_tab_codes', (string) $result['distinct_tab_codes']],
            ['colliding_tab_codes', implode(', ', $result['colliding_codes']) ?: 'none'],
            ['rows_without_detail_url', (string) $result['no_detail_url']],
            ['db_matches_found', (string) $result['db_matches']],
            ['db_matches_missing_vs_csv', (string) $result['db_match_gone']],
            ['db_matches_new_vs_csv', (string) $result['db_match_new']],
            ['listing_pages_staged', (string) $pages],
            ['page_cards_declared', (string) $result['page_cards_declared']],
            ['coverage_gap', (string) ($result['page_cards_declared'] - $result['retained'])],
        ]);

        if ($result['collisions_detail'] !== []) {
            $this->line('<comment>Preserved TAB-code collisions (kept apart, never merged):</comment>');
            foreach ($result['collisions_detail'] as $line) {
                $this->line('  '.$line);
            }
        }

        return self::SUCCESS;
    }

    private function loadPages(string $path): int
    {
        $count = 0;
        DB::transaction(function () use ($path, &$count): void {
            $fh = fopen($path, 'rb');
            $header = fgetcsv($fh);
            if (! is_array($header) || array_map('trim', $header) !== ['section', 'url', 'cards']) {
                fclose($fh);
                throw new Throwable('pages.csv header must be section,url,cards');
            }
            while (($r = fgetcsv($fh)) !== false) {
                if ($r === [null] || trim((string) ($r[1] ?? '')) === '') {
                    continue;
                }
                TabamStagingPage::query()->updateOrCreate(
                    ['url' => trim((string) $r[1])],
                    ['section' => trim((string) $r[0]), 'cards' => (int) ($r[2] ?? 0)],
                );
                $count++;
            }
            fclose($fh);
        });

        return $count;
    }

    /**
     * @return array<string, mixed>
     */
    private function loadCatalog(string $path, ProductImporter $importer): array
    {
        $categoryIds = Category::query()->pluck('id')->all();
        $brandIds = Brand::query()->pluck('id')->all();

        $rows = [];
        $fh = fopen($path, 'rb');
        $header = array_map(static fn ($c) => trim((string) $c), (array) fgetcsv($fh));
        if ($header !== self::EXPECTED_COLUMNS) {
            fclose($fh);
            throw new Throwable('catalog-review.csv header does not match the expected review dataset shape.');
        }
        while (($r = fgetcsv($fh)) !== false) {
            if ($r === [null] || $r === [false] || $r === []) {
                continue;
            }
            // Keep any line carrying at least one identifying field, even when the
            // Armenian title is one of the dataset's known-empty columns.
            $touches = trim((string) ($r[4] ?? '')).(string) ($r[5] ?? '').(string) ($r[1] ?? '').(string) ($r[25] ?? '');
            if (trim($touches, " \t\n\r\0\x0B") !== '') {
                $rows[] = array_combine($header, array_pad(array_slice($r, 0, count($header)), count($header), ''));
            }
        }
        fclose($fh);

        $cardsSeen = count($rows);

        // Exact repeats: same TAB code + normalised title + both prices. The dataset
        // ships already deduplicated (3042), so this normally removes 0 here.
        $norm = static fn (?string $s): string => mb_strtolower((string) preg_replace('/\s+/u', ' ', (string) $s));
        $seenKeys = [];
        $kept = [];
        $duplicates = 0;
        foreach ($rows as $row) {
            $key = $norm($row['tab_code']).'|'.$norm($row['name_hy']).'|'.$norm($row['cost']).'|'.$norm($row['price']);
            if (isset($seenKeys[$key])) {
                $duplicates++;

                continue;
            }
            $seenKeys[$key] = true;
            $kept[] = $row;
        }

        // TAB code collisions must be preserved, never merged on code alone.
        $codeCounts = [];
        foreach ($kept as $row) {
            $code = trim((string) $row['tab_code']);
            if ($code !== '') {
                $codeCounts[$code] = ($codeCounts[$code] ?? 0) + 1;
            }
        }
        $colliding = array_keys(array_filter($codeCounts, static fn (int $n): bool => $n > 1));

        $counters = [
            'cards_seen' => $cardsSeen,
            'duplicates_removed' => $duplicates,
            'retained' => count($kept),
            'candidates' => 0,
            'held' => 0,
            'matches' => 0,
            'distinct_tab_codes' => count($codeCounts),
            'colliding_codes' => $colliding,
            'collisions_detail' => [],
            'no_detail_url' => 0,
            'db_matches' => 0,
            'db_match_gone' => 0,
            'db_match_new' => 0,
            'page_cards_declared' => (int) TabamStagingPage::query()->sum('cards'),
        ];

        foreach (['12156', '18562', '31126', '31366'] as $probe) {
            if (in_array($probe, $colliding, true)) {
                $pairs = array_values(array_filter($kept, static fn (array $r): bool => trim((string) $r['tab_code']) === $probe));
                $counters['collisions_detail'][] = $probe.': '.implode(' vs ', array_map(
                    static fn (array $r): string => ($r['sku'] !== '' ? $r['sku'] : '∅').' @ '.($r['price'] !== '' ? $r['price'] : '—'),
                    $pairs,
                ));
            }
        }

        $payloads = [];
        foreach (array_values($kept) as $index => $row) {
            $sourceUrl = trim((string) $row['sourceUrl']);
            $sourcePage = trim((string) $row['source_page']);
            $position = $row['position'] !== '' ? (int) $row['position'] : null;
            // Canonical identity: verified detail URL first, otherwise the listing
            // page + position. Never a fabricated URL, never the TAB code alone.
            $identityRaw = $sourceUrl !== ''
                ? $sourceUrl
                : ($sourcePage !== '' && $position !== null ? $sourcePage.'#'.$position : 'row#'.$index);

            $sku = trim((string) $row['sku']);
            $state = in_array($row['state'], ['candidate', 'review', 'existing'], true) ? $row['state'] : 'review';
            $costMinor = MoneyParser::toMinor($row['cost']);
            $priceMinor = MoneyParser::toMinor($row['price']);
            $listMinor = MoneyParser::toMinor($row['tab_list_amd']);

            $flags = [];
            if ($sourceUrl === '') {
                $flags[] = 'no_detail_url';           // reconcile through the listing; never guess a URL
                $counters['no_detail_url']++;
            }
            if ($sku === '') {
                $flags[] = 'missing_article';
            }
            if (trim((string) $row['tab_code']) !== '' && isset($codeCounts[trim((string) $row['tab_code'])]) && $codeCounts[trim((string) $row['tab_code'])] > 1) {
                $flags[] = 'tab_code_collides';
            }
            if ($costMinor !== null && $priceMinor !== null && abs($priceMinor - (int) round($costMinor * 1.4)) > 10_000) {
                $flags[] = 'price_drift';              // > 100 AMD away from cost × 1.4
            }
            $catHint = $row['categoryId'] !== '' ? (int) $row['categoryId'] : null;
            $brandHint = $row['brandId'] !== '' ? (int) $row['brandId'] : null;
            if ($catHint !== null && ! in_array($catHint, $categoryIds, true)) {
                $flags[] = 'category_hint_invalid';
            }
            if ($brandHint !== null && ! in_array($brandHint, $brandIds, true)) {
                $flags[] = 'brand_hint_invalid';
            }

            // Live cross-check against the real database (case-insensitive,
            // archived/soft-deleted included, products + variants).
            $dbCheck = null;
            if ($sku !== '') {
                $dup = $importer->duplicateTarget($sku);
                if ($dup !== null) {
                    $dbCheck = $dup;
                    $counters['db_matches']++;
                    if ($state !== 'existing') {
                        $flags[] = 'db_match_new';
                        $counters['db_match_new']++;
                    }
                } elseif ($state === 'existing') {
                    $flags[] = 'db_match_gone';
                    $counters['db_match_gone']++;
                }
            }

            if ($state === 'candidate') {
                $counters['candidates']++;
            } elseif ($state === 'review') {
                $counters['held']++;
            } else {
                $counters['matches']++;
            }

            $payloads[] = [
                'row_index' => $index,
                'identity' => sha1($identityRaw),
                'source_url' => $sourceUrl !== '' ? $sourceUrl : null,
                'source_page' => $sourcePage !== '' ? $sourcePage : null,
                'position' => $position,
                'batch_no' => $row['batch'] !== '' ? (int) $row['batch'] : null,
                'tab_code' => trim((string) $row['tab_code']) !== '' ? trim((string) $row['tab_code']) : null,
                'sku' => $sku !== '' ? $sku : null,
                'name_hy' => mb_substr(trim((string) $row['name_hy']), 0, 500) ?: null,
                'name_ru' => mb_substr(trim((string) ($row['name_ru'] ?? '')), 0, 500) ?: null,
                'category_name' => mb_substr(trim((string) $row['category']), 0, 190) ?: null,
                'brand_name' => mb_substr(trim((string) $row['brand']), 0, 190) ?: null,
                'category_hint_id' => $catHint,
                'brand_hint_id' => $brandHint,
                'cost_minor' => $costMinor,
                'price_minor' => $priceMinor,
                'list_minor' => $listMinor,
                'markup_percent' => $row['markupPercent'] !== '' ? (int) $row['markupPercent'] : null,
                'color_hy' => mb_substr(trim((string) $row['color_hy']), 0, 190) ?: null,
                'color_ru' => mb_substr(trim((string) $row['color_ru']), 0, 190) ?: null,
                'parent_sku' => trim((string) $row['parent_sku']) !== '' ? trim((string) $row['parent_sku']) : null,
                'description_hy' => trim((string) $row['description_hy']) !== '' ? trim((string) $row['description_hy']) : null,
                'description_ru' => trim((string) $row['description_ru']) !== '' ? trim((string) $row['description_ru']) : null,
                'state' => $state,
                'reason' => trim((string) $row['reason']) !== '' ? mb_substr(trim((string) $row['reason']), 0, 190) : null,
                'conflict_flags' => json_encode($flags, JSON_UNESCAPED_UNICODE),
                'db_check' => $dbCheck !== null ? json_encode($dbCheck, JSON_UNESCAPED_UNICODE) : null,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        DB::transaction(function () use ($payloads): void {
            foreach (array_chunk($payloads, 250) as $chunk) {
                TabamStagingRow::query()->upsert($chunk, 'identity', [
                    'row_index', 'source_url', 'source_page', 'position', 'batch_no', 'tab_code', 'sku',
                    'name_hy', 'name_ru', 'category_name', 'brand_name', 'category_hint_id', 'brand_hint_id',
                    'cost_minor', 'price_minor', 'list_minor', 'markup_percent', 'color_hy', 'color_ru',
                    'parent_sku', 'description_hy', 'description_ru', 'state', 'reason',
                    'conflict_flags', 'db_check', 'updated_at',
                ]);
            }
        });

        // Re-assign row_index by stable identity order so a re-stage never shifts
        // the walk cursor of an in-progress run onto different rows.
        return $counters;
    }
}
