<?php

namespace App\Services\Content;

use App\Models\MediaAsset;
use Illuminate\Support\Carbon;

/**
 * Editorial QA over the assembled site content (V9 §1, §2).
 *
 * The port of `checkPublicContentCompleteness` in
 * client/src/services/mockApiContent.ts, plus the two codes the frontend
 * declared but never emitted: `missing_alt` (a referenced asset with no alt text
 * in either language -- an accessibility hole the spec calls out in 2) and
 * `broken_link` (an internal /pages/ link whose page is not published).
 *
 * Severities matter to the UI: `error` means a visitor sees a hole, `warning`
 * means a visitor sees something degraded. Nothing here rejects a save -- an
 * editor is allowed to publish work in progress, the dashboard only tells them
 * what is still missing.
 */
final class ContentCompletenessChecker
{
    /**
     * @param  array<string, mixed>  $content  a PublicSiteContent-shaped aggregate
     * @return list<array{severity: string, code: string, where: string, detail: string}>
     */
    public function check(array $content): array
    {
        $issues = [];
        $now = microtime(true) * 1000;

        $siteInfo = (array) ($content['siteInfo'] ?? []);
        $this->checkLocalized($siteInfo['brandName'] ?? null, 'siteInfo.brandName', true, $issues);
        $this->checkLocalized($siteInfo['tagline'] ?? null, 'siteInfo.tagline', false, $issues);

        foreach ((array) ($content['home']['blocks'] ?? []) as $block) {
            if (! is_array($block) || ($block['kind'] ?? null) !== 'hero') {
                continue;
            }

            $this->checkLocalized($block['headline'] ?? null, 'home.hero.headline', true, $issues);
            $this->checkLocalized($block['subtext'] ?? null, 'home.hero.subtext', false, $issues);
        }

        foreach ((array) ($content['heroSlides']['slides'] ?? []) as $index => $slide) {
            if (! is_array($slide)) {
                continue;
            }

            $where = 'heroSlide.'.($slide['id'] ?? $index);
            $this->checkLocalized($slide['heading'] ?? null, "{$where}.heading", true, $issues);
            $this->checkLocalized($slide['description'] ?? null, "{$where}.description", false, $issues);
        }

        $dailyOffer = $content['dailyOffer'] ?? null;

        if (is_array($dailyOffer)) {
            $this->checkLocalized($dailyOffer['heading'] ?? null, 'dailyOffer.heading', false, $issues);
            $this->checkExpired($dailyOffer['endsAt'] ?? null, 'dailyOffer', 'Daily offer end date has passed', $now, $issues);
        }

        foreach ((array) ($content['benefits']['items'] ?? []) as $index => $item) {
            if (! is_array($item)) {
                continue;
            }

            $where = 'benefits.'.($item['id'] ?? $index);
            $this->checkLocalized($item['title'] ?? null, "{$where}.title", true, $issues);
            $this->checkLocalized($item['text'] ?? null, "{$where}.text", false, $issues);
        }

        $cta = $content['cta'] ?? null;

        if (is_array($cta)) {
            $this->checkLocalized($cta['title'] ?? null, 'cta.title', true, $issues);
            $this->checkLocalized($cta['text'] ?? null, 'cta.text', false, $issues);
        }

        foreach ((array) ($content['faq']['items'] ?? []) as $index => $item) {
            if (! is_array($item)) {
                continue;
            }

            $this->checkLocalized(
                $item['question'] ?? null,
                'faq.'.($item['id'] ?? $index).'.question',
                true,
                $issues,
            );
        }

        $pages = (array) ($content['pages'] ?? []);

        foreach ((array) ($content['banners'] ?? []) as $index => $banner) {
            if (! is_array($banner)) {
                continue;
            }

            $where = 'banner.'.($banner['id'] ?? $index);
            $this->checkLocalized($banner['title'] ?? null, "{$where}.title", true, $issues);
            $this->checkExpired($banner['endsAt'] ?? null, $where, 'Banner end date has passed', $now, $issues);
            $this->checkInternalPageLink($banner['link'] ?? null, $pages, $where, $issues);
        }

        foreach ((array) ($content['navigation']['header'] ?? []) as $index => $link) {
            if (is_array($link)) {
                $this->checkInternalPageLink(
                    $link['href'] ?? ($link['url'] ?? null),
                    $pages,
                    'navigation.header['.$index.']',
                    $issues,
                );
            }
        }

        $this->checkAltText($content, $issues);

        return $issues;
    }

    /**
     * @param  array<string, mixed>  $issues
     */
    private function checkLocalized(mixed $value, string $where, bool $required, array &$issues): void
    {
        $hy = trim((string) (is_array($value) ? ($value['hy'] ?? '') : ''));
        $ru = trim((string) (is_array($value) ? ($value['ru'] ?? '') : ''));

        if ($hy === '' && $ru === '') {
            if ($required) {
                $issues[] = [
                    'severity' => 'error',
                    'code' => 'empty_field',
                    'where' => $where,
                    'detail' => 'Both hy and ru are empty',
                ];
            }

            return;
        }

        if ($ru === '') {
            $issues[] = [
                'severity' => 'warning',
                'code' => 'missing_translation',
                'where' => $where,
                'detail' => 'Missing ru translation',
            ];
        }
    }

    private function checkExpired(mixed $endsAt, string $where, string $detail, float $now, array &$issues): void
    {
        if (! is_string($endsAt) || trim($endsAt) === '') {
            return;
        }

        try {
            $until = (int) Carbon::parse($endsAt)->getTimestampMs();
        } catch (\Throwable) {
            return;
        }

        if ($until <= $now) {
            $issues[] = [
                'severity' => 'warning',
                'code' => 'expired_banner',
                'where' => $where,
                'detail' => $detail,
            ];
        }
    }

    /**
     * @param  array<array-key, mixed>  $pages
     * @param  array<string, mixed>  $issues
     */
    private function checkInternalPageLink(mixed $href, array $pages, string $where, array &$issues): void
    {
        if (! is_string($href)) {
            return;
        }

        if (preg_match('#^/pages/([a-z0-9\-]+)$#', $href, $matches) !== 1) {
            return;
        }

        if (! array_key_exists($matches[1], $pages)) {
            $issues[] = [
                'severity' => 'error',
                'code' => 'broken_link',
                'where' => $where,
                'detail' => "Links to page '{$matches[1]}' which is not published",
            ];
        }
    }

    /**
     * Every referenced asset must carry alt text in at least one language, or a
     * screen reader announces nothing at all.
     *
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $issues
     */
    private function checkAltText(array $content, array &$issues): void
    {
        $mediaUrls = (array) ($content['mediaUrls'] ?? []);

        if ($mediaUrls === []) {
            return;
        }

        $referenced = [];

        foreach ([$content['home'] ?? [], $content['heroSlides'] ?? [], $content['siteInfo'] ?? [], $content['dailyOffer'] ?? []] as $document) {
            foreach (MediaReferences::in($document) as $id) {
                $referenced[$id] = true;
            }
        }

        foreach ((array) ($content['banners'] ?? []) as $banner) {
            foreach (MediaReferences::in($banner) as $id) {
                $referenced[$id] = true;
            }
        }

        foreach ($content['pages'] ?? [] as $slug => $page) {
            foreach (MediaReferences::in($page) as $id) {
                $referenced[$id] = true;
            }
        }

        $assets = MediaAsset::query()->whereIn('uuid', array_keys($referenced))->get();

        foreach ($assets as $asset) {
            $alt = $asset->altMap();

            if (trim($alt['hy']) === '' && trim($alt['ru']) === '') {
                $issues[] = [
                    'severity' => 'warning',
                    'code' => 'missing_alt',
                    'where' => 'media.'.$asset->uuid,
                    'detail' => "Alt text is empty ({$asset->filename})",
                ];
            }
        }
    }
}
