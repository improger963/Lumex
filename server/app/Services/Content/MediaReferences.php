<?php

namespace App\Services\Content;

/**
 * Extracts media-asset references from an authored document (V9 §2).
 *
 * Content never stores a URL for library artwork -- it stores the asset id
 * (`imageMediaId`, `logoMediaId`, a rich-text `image` block's `mediaId`), so the
 * library can rename, re-encode or refuse to delete a file without hunting for
 * string matches across every record.
 *
 * The key rule is deliberately narrow: any key whose name ENDS in `mediaId`,
 * whatever its leading case -- the editor emits `mediaId` on a rich-text image
 * block but `imageMediaId`, `logoMediaId` and `ogImageMediaId` everywhere else,
 * and a case-sensitive suffix test would silently miss the fields that matter and
 * let an asset with no alt text through the accessibility pass.
 */
final class MediaReferences
{
    private const KEY_SUFFIX = '/mediaid$/iu';

    /**
     * @param  mixed  $value  a decoded content payload
     * @return list<string> referenced asset ids, unique and ordered
     */
    public static function in(mixed $value): array
    {
        $found = [];
        self::collect($value, $found);
        $ids = array_keys($found);
        sort($ids);

        return $ids;
    }

    /**
     * @param  array<string, true>  $found
     */
    private static function collect(mixed $value, array &$found): void
    {
        if (! is_array($value)) {
            return;
        }

        foreach ($value as $key => $item) {
            if (is_string($key) && preg_match(self::KEY_SUFFIX, $key) === 1 && is_string($item) && $item !== '') {
                $found[$item] = true;
            }

            if (is_array($item)) {
                self::collect($item, $found);
            }
        }
    }
}
