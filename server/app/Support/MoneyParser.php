<?php

namespace App\Support;

use App\Domain\Money;
use App\Enums\Currency as CurrencyEnum;
use App\Exceptions\ApiException;
use InvalidArgumentException;

/**
 * Boundary converter between the frontend's numeric price fields and the
 * integer luma the database stores (V3 §07 / §22).
 *
 * The catalog types model `price` / `costPrice` as JS numbers in AMD major
 * units; the server must never do float money arithmetic. We normalise the
 * incoming scalar to a fixed-precision decimal string and let App\Domain\Money
 * (the single money authority) turn it into exact minor units. Out-of-range or
 * malformed amounts are refused rather than silently rounded.
 */
final class MoneyParser
{
    /** @return int|null integer minor units (luma), or null when nothing supplied */
    public static function toMinor(mixed $major): ?int
    {
        if ($major === null || $major === '' || ! is_numeric($major)) {
            return null;
        }

        $scale = CurrencyEnum::default()->minorUnits();
        $decimal = number_format((float) $major, $scale, '.', '');

        try {
            return Money::fromString($decimal)->minorUnits;
        } catch (InvalidArgumentException) {
            throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => 'price']));
        }
    }
}
