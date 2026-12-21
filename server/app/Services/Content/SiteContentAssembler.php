<?php

namespace App\Services\Content;

use App\Enums\ContentKind;
use App\Enums\ContentStatus;
use App\Models\ContentRecord;
use App\Models\MediaAsset;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Builds the public content aggregate the storefront reads in one round trip
 * (V9 §1) -- the server-side twin of `assembleSiteContent` in
 * client/src/services/mockApiContent.ts.
 *
 * Two rules define it:
 *
 *   1. Only what a visitor may see. A record is included iff its status/window
 *      is effective at `now` (ContentStatus), so a draft or an expired campaign
 *      is structurally absent rather than filtered in the browser.
 *   2. Never invent copy. Every section falls back to the SAME empty shape the
 *      mock returns, so a component reads an empty string instead of undefined.
 *      Missing translations are reported by the completeness pass, not silently
 *      repaired here.
 *
 * The staff preview passes $includeDrafts and gets every record: the admin
 * preview ribbon needs to render work in progress, and it must not schedule a
 * boundary refresh because it already shows what the future holds.
 */
final class SiteContentAssembler
{
    /** Title pattern fallback, identical to client/src/lib/brand.ts. */
    public const DEFAULT_TITLE_TEMPLATE = "%s \u{2014} LUMEX";

    public const DEFAULT_BRAND_NAME = 'LUMEX';

    /**
     * @return array<string, mixed> the PublicSiteContent payload
     */
    public function assemble(bool $includeDrafts = false, ?Carbon $now = null): array
    {
        $now ??= Carbon::now();
        $nowMs = (int) ($now->getTimestampMs());

        $records = ContentRecord::query()->orderBy('key')->get();
        $visible = $includeDrafts
            ? $records
            : $records->filter(fn (ContentRecord $record) => $record->isVisibleAt($now));

        $byKey = [];
        $pages = [];

        foreach ($visible as $record) {
            $byKey[$record->key] = $record;

            if ($record->kind === ContentKind::Page) {
                $slug = (string) ($record->data['slug'] ?? $record->slug ?? '');

                if ($slug !== '') {
                    $pages[$slug] = $record->data;
                }
            }
        }

        $siteInfo = $this->payload($byKey, ContentKind::SiteInfo);
        $announcement = $this->payload($byKey, ContentKind::Announcement);
        $cta = $this->payload($byKey, ContentKind::Cta);
        $heroSlides = $this->payload($byKey, ContentKind::HeroSlides);
        $dailyOffer = $this->payload($byKey, ContentKind::DailyOffer);
        $banners = $this->payload($byKey, ContentKind::Banners);
        $benefits = $this->payload($byKey, ContentKind::Benefits);
        if ($benefits === null && $records->contains(fn (ContentRecord $record) => $record->key === 'benefits'
            && $record->kind === ContentKind::Benefits && ($record->data['contentSource'] ?? null) === 'standalone')) {
            // Retain the explicitly selected authority, never its unpublished copy.
            // Hiding the dedicated record must not revive retained inline home data.
            $benefits = ['items' => [], 'contentSource' => 'standalone'];
        }
        $faq = $this->payload($byKey, ContentKind::Faq);
        $navigation = $this->payload($byKey, ContentKind::Navigation);
        $home = $this->payload($byKey, ContentKind::Home);
        $consent = $this->payload($byKey, ContentKind::Consent);
        $seo = $this->payload($byKey, ContentKind::Seo);

        return [
            'siteInfo' => $siteInfo ?? $this->emptySiteInfo(),
            'navigation' => $navigation ?? [
                'header' => [],
                'megaMenuFeatured' => [],
                'footerColumns' => [],
                'bottomNav' => [],
            ],
            'home' => $home ?? ['blocks' => []],
            'banners' => $this->liveBanners($banners['items'] ?? null, $nowMs),
            'heroSlides' => $this->liveHeroSlides($heroSlides, $nowMs),
            'dailyOffer' => $dailyOffer !== null ? $this->resolveDailyOffer($dailyOffer, $nowMs) : null,
            'announcement' => ($announcement !== null && ($announcement['enabled'] ?? false) === true
                && $this->withinWindow($announcement['startsAt'] ?? null, $announcement['endsAt'] ?? null, $nowMs))
                ? $announcement
                : null,
            'benefits' => $benefits ?? ['items' => []],
            'cta' => ($cta !== null && ($cta['enabled'] ?? false) === true) ? $cta : null,
            'faq' => $faq ?? ['categories' => [], 'items' => []],
            'consent' => $consent ?? $this->emptyConsent(),
            'seo' => $seo ?? $this->emptySeo(),
            'pages' => $pages,
            'mediaUrls' => $this->mediaMap(),
            'nextScheduleChangeAt' => $includeDrafts
                ? null
                : $this->nextBoundary($records, $now),
        ];
    }

    /**
     * Public media only, keyed by the id content records reference. A private
     * document is structurally absent here -- that is what keeps an unauthenticated
     * homepage from ever learning that a protected file exists.
     *
     * @return array<string, array<string, mixed>>
     */
    public function mediaMap(): array
    {
        $map = [];

        foreach (MediaAsset::query()->public()->orderByDesc('created_at')->get() as $asset) {
            $url = $asset->publicUrl();

            if ($url === null) {
                continue;
            }

            $row = [
                'id' => $asset->uuid,
                'url' => $url,
                'filename' => $asset->filename,
                'alt' => $asset->altMap(),
                'createdAt' => $asset->created_at?->toIso8601String() ?? '',
            ];

            if ($asset->width !== null) {
                $row['width'] = $asset->width;
            }

            if ($asset->height !== null) {
                $row['height'] = $asset->height;
            }

            if ($asset->uploaded_by !== null && $asset->uploaded_by !== '') {
                $row['uploadedBy'] = $asset->uploaded_by;
            }

            $map[$asset->uuid] = $row;
        }

        return $map;
    }

    // -------------------------------------------------------- section rules

    /**
     * @param  array<string, ContentRecord>  $byKey
     * @return array<array-key, mixed>|null
     */
    private function payload(array $byKey, ContentKind $kind): ?array
    {
        $key = $kind->singletonKey();

        if ($key === null) {
            return null;
        }

        $record = $byKey[$key] ?? null;

        if ($record === null || $record->kind !== $kind) {
            return null;
        }

        return is_array($record->data) ? $record->data : null;
    }

    /**
     * @return list<array<array-key, mixed>>
     */
    private function liveBanners(mixed $items, int $nowMs): array
    {
        if (! is_array($items)) {
            return [];
        }

        $live = [];

        foreach ($items as $banner) {
            if (! is_array($banner) || ($banner['enabled'] ?? false) !== true) {
                continue;
            }

            if (! $this->withinWindow($banner['startsAt'] ?? null, $banner['endsAt'] ?? null, $nowMs)) {
                continue;
            }

            $live[] = $banner;
        }

        usort($live, fn (array $a, array $b): int => ((int) ($b['priority'] ?? 0)) <=> ((int) ($a['priority'] ?? 0)));

        return $live;
    }

    /**
     * @param  array<array-key, mixed>|null  $record
     * @return array<array-key, mixed>
     */
    private function liveHeroSlides(?array $record, int $nowMs): array
    {
        $config = $record ?? ['enabled' => true, 'autoplayMs' => 6000, 'transition' => 'fade', 'slides' => []];
        $slides = is_array($config['slides'] ?? null) ? $config['slides'] : [];

        $live = [];

        foreach ($slides as $slide) {
            if (! is_array($slide) || ($slide['enabled'] ?? false) !== true) {
                continue;
            }

            if (! $this->withinWindow($slide['startsAt'] ?? null, $slide['endsAt'] ?? null, $nowMs)) {
                continue;
            }

            $live[] = $slide;
        }

        usort($live, fn (array $a, array $b): int => ((int) ($a['order'] ?? 0)) <=> ((int) ($b['order'] ?? 0)));

        $config['slides'] = $live;

        return $config;
    }

    /**
     * Resolves the administratively scheduled daily offers into the single offer
     * the storefront card receives (port of `resolveDailyOffer`).
     *
     * Conflict rule is deterministic: among the enabled entries whose window is
     * open, the highest priority wins; ties break on the later startsAt, then on
     * list order. With no live entry the base fields apply, so disabling an entry
     * degrades to the default offer instead of an empty card.
     *
     * NOTE: this decides WHICH product is featured and what artwork and copy
     * surround it. The discount itself is never computed here -- PricingEngine
     * and PromotionEngine own it and the storefront merges their answer
     * (GET /pricing/daily-offer), so there is exactly one promotion system.
     *
     * @param  array<array-key, mixed>  $record
     * @return array<array-key, mixed>|null
     */
    private function resolveDailyOffer(array $record, int $nowMs): ?array
    {
        if (($record['enabled'] ?? false) !== true) {
            return null;
        }

        $entries = is_array($record['scheduled'] ?? null) ? array_values($record['scheduled']) : [];
        $candidates = [];

        foreach ($entries as $index => $entry) {
            if (! is_array($entry) || ($entry['enabled'] ?? false) !== true) {
                continue;
            }

            if (! $this->withinWindow($entry['startsAt'] ?? null, $entry['endsAt'] ?? null, $nowMs)) {
                continue;
            }

            $candidates[] = ['entry' => $entry, 'index' => $index];
        }

        usort($candidates, function (array $a, array $b): int {
            $priority = ((int) ($b['entry']['priority'] ?? 0)) <=> ((int) ($a['entry']['priority'] ?? 0));

            if ($priority !== 0) {
                return $priority;
            }

            $startCompare = $this->epochMs($b['entry']['startsAt'] ?? null) <=> $this->epochMs($a['entry']['startsAt'] ?? null);

            return $startCompare !== 0 ? $startCompare : $a['index'] <=> $b['index'];
        });

        $winner = $candidates[0]['entry'] ?? null;

        if (is_array($winner)) {
            $productId = array_key_exists('productId', $winner) ? $winner['productId'] : ($record['productId'] ?? null);
            $mode = ($record['mode'] ?? 'auto') === 'hidden'
                ? 'hidden'
                : ($productId !== null && $productId !== '' ? 'manual' : ($record['mode'] ?? 'auto'));

            $merged = $record;
            $merged['mode'] = $mode;
            $merged['productId'] = $productId;

            foreach (['imageMediaId', 'imageUrl', 'label', 'heading', 'note', 'ctaLabel'] as $field) {
                if (array_key_exists($field, $winner)) {
                    $merged[$field] = $winner[$field];
                }
            }

            if (array_key_exists('showCountdown', $winner)) {
                $merged['showCountdown'] = $winner['showCountdown'];
            }

            foreach (['startsAt', 'endsAt'] as $field) {
                if (isset($winner[$field])) {
                    $merged[$field] = $winner[$field];
                } else {
                    unset($merged[$field]);
                }
            }
        } else {
            $merged = $record;
        }

        unset($merged['scheduled']);

        if (($merged['mode'] ?? 'auto') === 'hidden') {
            return null;
        }

        if (! $this->withinWindow($merged['startsAt'] ?? null, $merged['endsAt'] ?? null, $nowMs)) {
            return null;
        }

        return $merged;
    }

    /**
     * @param  Collection<array-key, ContentRecord>  $records
     */
    private function nextBoundary($records, Carbon $now): ?int
    {
        $windows = [];

        foreach ($records as $record) {
            $windows[] = [
                'status' => $record->status,
                'publish_at' => $record->publish_at,
                'unpublish_at' => $record->unpublish_at,
            ];
        }

        $boundary = ContentStatus::nextBoundary($windows, $now);
        $next = $boundary !== null ? (int) $boundary->getTimestampMs() : null;
        $nowMs = (int) $now->getTimestampMs();
        foreach ($records as $record) {
            // Private/draft schedules must never leak through the public aggregate.
            if (! $record->isVisibleAt($now)) {
                continue;
            }
            $data = $record->data;
            $items = match ($record->kind) {
                ContentKind::Banners => $data['items'] ?? [],
                ContentKind::HeroSlides => ($data['enabled'] ?? false) ? ($data['slides'] ?? []) : [],
                ContentKind::DailyOffer => ($data['enabled'] ?? false) ? array_merge([$data], $data['scheduled'] ?? []) : [],
                ContentKind::Announcement => [$data],
                default => [],
            };
            foreach ($items as $item) {
                if (! is_array($item) || ($item['enabled'] ?? false) !== true) {
                    continue;
                }
                foreach (['startsAt', 'endsAt'] as $field) {
                    $at = $this->epochMs($item[$field] ?? null);
                    if ($at !== null && $at > $nowMs && ($next === null || $at < $next)) {
                        $next = $at;
                    }
                }
            }
        }

        return $next;
    }

    // -------------------------------------------------------------- plumbing

    private function withinWindow(mixed $startsAt, mixed $endsAt, int $nowMs): bool
    {
        $start = $this->epochMs($startsAt);
        $end = $this->epochMs($endsAt);

        if ($start !== null && $nowMs < $start) {
            return false;
        }

        return ! ($end !== null && $nowMs >= $end);
    }

    private function epochMs(mixed $value): ?int
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return (int) Carbon::parse($value)->getTimestampMs();
        } catch (\Throwable) {
            return null;
        }
    }

    /** @return array<string, mixed> */
    private function emptySiteInfo(): array
    {
        return [
            'brandName' => ['hy' => '', 'ru' => ''],
            'tagline' => ['hy' => '', 'ru' => ''],
            'description' => ['hy' => '', 'ru' => ''],
            'copyright' => ['hy' => '', 'ru' => ''],
        ];
    }

    /** @return array<string, mixed> */
    private function emptyConsent(): array
    {
        return [
            'cookieBanner' => [
                'title' => ['hy' => '', 'ru' => ''],
                'text' => ['hy' => '', 'ru' => ''],
                'acceptLabel' => ['hy' => '', 'ru' => ''],
                'rejectLabel' => ['hy' => '', 'ru' => ''],
            ],
        ];
    }

    /** @return array<string, mixed> */
    private function emptySeo(): array
    {
        return [
            'titleTemplate' => self::DEFAULT_TITLE_TEMPLATE,
            'defaultDescription' => ['hy' => '', 'ru' => ''],
            'hreflang' => ['hy' => 'hy', 'ru' => 'ru'],
            'overrides' => [],
        ];
    }
}
