<?php

namespace App\Enums;

/**
 * Product lifecycle (§07).
 *
 * Independent from inventory availability — a published product may be out of
 * stock, and a draft may have stock. Only `Published` rows are ever returned
 * through the public catalog API; `Draft` lets incomplete products persist.
 */
enum ProductStatus: string
{
    case Draft = 'draft';
    case Published = 'published';
    case Archived = 'archived';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }

    public function isTerminal(): bool
    {
        return $this === self::Archived;
    }
}
