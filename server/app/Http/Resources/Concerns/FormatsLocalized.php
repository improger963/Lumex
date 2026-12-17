<?php

namespace App\Http\Resources\Concerns;

/**
 * V7 localized projection helper. Payment/delivery method names and
 * instructions are stored as JSON columns; depending on how the row was
 * written they may be a plain string, a {hy, ru} map, or already-scalar.
 * This resolver always yields a scalar string for the request locale.
 */
trait FormatsLocalized
{
    protected function localized(mixed $value, string $locale): ?string
    {
        if ($value === null) {
            return null;
        }

        if (! is_array($value)) {
            return (string) $value;
        }

        $primary = $value[$locale] ?? $value['hy'] ?? $value['ru'] ?? null;

        return $primary === null ? null : (string) $primary;
    }
}
