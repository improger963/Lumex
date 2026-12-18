<?php

namespace App\Enums;

/**
 * CMS content kinds (V9 §1).
 *
 * Values are camelCase because they are the frontend's own vocabulary
 * (`ContentKind` in client/src/services/types.ts) — the API must not require a
 * translation layer to read its own records back.
 *
 * `capability()` mirrors `KIND_CAPABILITY` in client/src/lib/contentRules.ts:
 * the client hides an editor it has no right to use, and the server refuses the
 * write anyway. The two lists must stay identical, otherwise a manager who is
 * allowed to edit banners in the UI is rejected by the API (or, worse, the
 * reverse).
 */
enum ContentKind: string
{
    case SiteInfo = 'siteInfo';
    case Navigation = 'navigation';
    case Home = 'home';
    case Banners = 'banners';
    case HeroSlides = 'heroSlides';
    case DailyOffer = 'dailyOffer';
    case Announcement = 'announcement';
    case Benefits = 'benefits';
    case Cta = 'cta';
    case Faq = 'faq';
    case Page = 'page';
    case Consent = 'consent';
    case Seo = 'seo';

    /** The capability required to read and edit this kind (docs/ADMIN.md). */
    public function capability(): string
    {
        return match ($this) {
            self::SiteInfo => Permission::CONTENT_SITE_INFO,
            self::Navigation => Permission::CONTENT_NAVIGATION,
            self::Home => Permission::CONTENT_HOME_BUILDER,
            self::Banners => Permission::CONTENT_BANNERS,
            self::HeroSlides, self::DailyOffer => Permission::CONTENT_MERCHANDISING,
            self::Announcement => Permission::CONTENT_ANNOUNCEMENT,
            self::Benefits => Permission::CONTENT_BENEFITS,
            self::Cta => Permission::CONTENT_CTA,
            self::Faq => Permission::CONTENT_FAQ,
            self::Page => Permission::CONTENT_PAGES,
            self::Consent => Permission::CONTENT_LEGAL,
            self::Seo => Permission::CONTENT_SEO,
        };
    }

    /**
     * The fixed authoring key for singleton kinds. Pages are not singletons —
     * they key on their slug via ContentKind::pageKey().
     */
    public function singletonKey(): ?string
    {
        return match ($this) {
            self::SiteInfo => 'site-info',
            self::Navigation => 'navigation',
            self::Home => 'home',
            self::Banners => 'banners',
            self::HeroSlides => 'hero-slides',
            self::DailyOffer => 'daily-offer',
            self::Announcement => 'announcement',
            self::Benefits => 'benefits',
            self::Cta => 'cta',
            self::Faq => 'faq',
            self::Consent => 'consent',
            self::Seo => 'seo',
            self::Page => null,
        };
    }

    public static function pageKey(string $slug): string
    {
        return 'page:'.$slug;
    }

    /**
     * The capability an authoring key falls under, or null when no screen owns it.
     * Lets a Form Request authorise BEFORE the record is loaded, so a caller who
     * cannot manage the kind never learns whether the record exists.
     */
    public static function capabilityForKey(string $key): ?string
    {
        return self::kindForKey($key)?->capability();
    }

    /**
     * Resolve the kind an authoring key belongs to. `page:*` is a page; every
     * other key must be a registered singleton, so a stray key can never create
     * a record that no screen can read.
     */
    public static function kindForKey(string $key): ?self
    {
        if (str_starts_with($key, 'page:')) {
            return self::Page;
        }

        foreach (self::cases() as $case) {
            if ($case->singletonKey() === $key) {
                return $case;
            }
        }

        return null;
    }

    /** @return list<string> every singleton key, in seed order */
    public static function singletonKeys(): array
    {
        $keys = [];

        foreach (self::cases() as $case) {
            $key = $case->singletonKey();

            if ($key !== null) {
                $keys[] = $key;
            }
        }

        return $keys;
    }
}
