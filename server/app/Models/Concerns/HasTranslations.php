<?php

namespace App\Models\Concerns;

use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Shared localized-content helpers for the catalog models (Category, Brand,
 * Product, AttributeDefinition, AttributeOption).
 *
 * Each including model declares its own `translations(): HasMany` relation to
 * its concrete translation table (which carries a real foreign key, not a
 * polymorphic pair — see the *_translations migrations). This trait only adds
 * read/write conveniences on top of that relation.
 *
 * Lookups fall back to the default locale (hy) then any available row so a
 * partially translated entity still renders. `setTranslations()` upserts the
 * hy/ru set in one call and is the single write path used by the Actions,
 * keeping Armenian/Russian parity (§28).
 */
trait HasTranslations
{
    /** @return HasMany<Model> */
    abstract public function translations(): HasMany;

    protected function defaultLocale(): string
    {
        return (string) config('lumex.default_locale', 'hy');
    }

    /** Localized string map for the frontend (every configured locale, always present). */
    public function localized(string $field): array
    {
        $out = [];
        foreach ((array) config('lumex.locales', ['hy', 'ru']) as $loc) {
            $out[$loc] = $this->translationValue($field, $loc) ?? '';
        }

        return $out;
    }

    public function translationValue(string $field, ?string $locale = null): ?string
    {
        $locale ??= $this->defaultLocale();

        /** @var Collection<int, Model> $rows */
        $rows = $this->relationLoaded('translations') ? $this->translations : $this->translations()->get();

        $row = $rows->firstWhere('locale', $locale)
            ?? $rows->firstWhere('locale', $this->defaultLocale())
            ?? $rows->first();

        return $row === null ? null : (string) $row->{$field};
    }

    /**
     * @param  array<string, array<string, string|null>>  $map  locale => [field => value]
     */
    public function setTranslations(array $map): void
    {
        foreach ($map as $locale => $fields) {
            if (! is_array($fields) || $fields === []) {
                continue;
            }
            $this->translations()->updateOrCreate(['locale' => $locale], $fields);
        }

        // Force a reload so reads later in the same request observe the change.
        $this->unsetRelation('translations');
    }
}
