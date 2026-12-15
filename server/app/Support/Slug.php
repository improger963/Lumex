<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Slug helpers for the catalog (V3 §05 / §06 / §08).
 *
 * Armenian and Russian titles do not transliterate cleanly through
 * Str::slug(), so a stable slug is either supplied by the operator or derived
 * from an ASCII-safe seed (SKU / code / latin name). When nothing ASCII-usable
 * exists we fall back to a prefixed random token so uniqueness and stability
 * still hold — the readable slug can be edited later.
 */
final class Slug
{
    /**
     * @param  list<string|null>  $seeds  tried in order until one slugifies
     */
    public static function make(?string $explicit, array $seeds, string $prefix = 'x'): string
    {
        $candidate = self::normalize((string) $explicit);

        if ($candidate === '') {
            foreach ($seeds as $seed) {
                $candidate = self::normalize((string) $seed);
                if ($candidate !== '') {
                    break;
                }
            }
        }

        return $candidate !== '' ? $candidate : $prefix.'-'.Str::lower(Str::random(8));
    }

    public static function normalize(string $value): string
    {
        // Transliterate where possible, then strip to url-safe characters.
        $folded = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $value) ?: $value;

        return Str::slug($folded);
    }
}
