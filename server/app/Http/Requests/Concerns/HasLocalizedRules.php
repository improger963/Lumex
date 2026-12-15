<?php

namespace App\Http\Requests\Concerns;

/**
 * Reusable validation rules for the catalog (V3 §09 / §28).
 *
 * LocalizedString inputs arrive as `{ hy, ru }` objects. Armenian is the
 * primary locale and required; Russian is expected for parity but tolerated as
 * empty on drafts (§28 keeps both, the storefront falls back to hy).
 */
trait HasLocalizedRules
{
    /**
     * @return array<string, list<string>>
     */
    protected function localizedRules(string $field, bool $required = true, int $max = 180): array
    {
        return [
            "{$field}.hy" => [$required ? 'required' : 'nullable', 'string', "max:{$max}"],
            "{$field}.ru" => ['nullable', 'string', "max:{$max}"],
        ];
    }

    /**
     * @return array<string, list<string>>
     */
    protected function seoRules(string $prefix = 'seo'): array
    {
        return [
            "{$prefix}.title.hy" => ['nullable', 'string', 'max:180'],
            "{$prefix}.title.ru" => ['nullable', 'string', 'max:180'],
            "{$prefix}.description.hy" => ['nullable', 'string', 'max:320'],
            "{$prefix}.description.ru" => ['nullable', 'string', 'max:320'],
            "{$prefix}.keywords.hy" => ['nullable', 'string', 'max:320'],
            "{$prefix}.keywords.ru" => ['nullable', 'string', 'max:320'],
        ];
    }
}
