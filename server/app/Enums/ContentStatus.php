<?php

namespace App\Enums;

use Illuminate\Support\Carbon;

/**
 * CMS publication status (V9 §1).
 *
 * Mirrors `isPubliclyEffective` in client/src/lib/contentRules.ts exactly —
 * the server is now the authority on what a visitor may see, so the rule cannot
 * live only in the browser:
 *
 *   draft     → never visible
 *   published → visible, unless an unpublish_at boundary has been reached
 *   scheduled → visible only inside [publish_at, unpublish_at)
 *
 * The half-open interval matters: a campaign that ends at 00:00 is gone at
 * 00:00, not one second later.
 */
enum ContentStatus: string
{
    case Draft = 'draft';
    case Published = 'published';
    case Scheduled = 'scheduled';

    public function isEffective(?Carbon $publishAt, ?Carbon $unpublishAt, ?Carbon $now = null): bool
    {
        if ($this === self::Draft) {
            return false;
        }

        $now ??= Carbon::now();

        if ($publishAt !== null && $now->lt($publishAt)) {
            return false;
        }

        return ! ($unpublishAt !== null && $now->greaterThanOrEqualTo($unpublishAt));
    }

    /**
     * Earliest future boundary at which visibility changes, used by the public
     * aggregate so the storefront refetches exactly when a schedule takes effect
     * instead of polling. Past timestamps and drafts are ignored — a visitor
     * never sees a draft, so its schedule is nobody's business.
     *
     * @param  iterable<array{status: self, publish_at: ?Carbon, unpublish_at: ?Carbon}>  $records
     */
    public static function nextBoundary(iterable $records, ?Carbon $now = null): ?Carbon
    {
        $now ??= Carbon::now();
        $next = null;

        foreach ($records as $record) {
            if ($record['status'] === self::Draft) {
                continue;
            }

            foreach ([$record['publish_at'], $record['unpublish_at']] as $at) {
                if (! $at instanceof Carbon || $at->lte($now)) {
                    continue;
                }

                if ($next === null || $at->lt($next)) {
                    $next = $at;
                }
            }
        }

        return $next;
    }
}
