<?php

namespace App\Http\Resources\Concerns;

use App\Domain\Money;

/**
 * Minor-unit → presentation conversion for API Resources (V3).
 *
 * Authoritative amounts are always integer luma in the database and in
 * App\Domain\Money. The frontend catalog types model `price`/`cost` as numbers,
 * so at the response boundary we render the exact decimal. Nothing here does
 * arithmetic — conversion only — keeping Money the single money authority.
 */
trait FormatsMoney
{
    protected function major(?int $minorUnits): ?float
    {
        if ($minorUnits === null) {
            return null;
        }

        return (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
