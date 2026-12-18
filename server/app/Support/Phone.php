<?php

namespace App\Support;

/**
 * Phone canonicalisation for identity matching (V9 §3).
 *
 * A port of normalizePhoneDigits() in client/src/services/mockApiCore.ts, kept
 * byte-for-byte equivalent: digits only, and a leading-trunk local number
 * (`0` + 8 digits) is expanded to the `374` country form. Every comparison on the
 * server — notification preference lookup, message-history ownership, order
 * contact matching — goes through here so two people cannot accidentally share a
 * subscription because one of them typed a space, and so the frontend's idea of
 * "the same number" and the backend's cannot disagree.
 *
 * It deliberately does NOT validate: an unusable number is a delivery failure the
 * outbox records, not a reason to refuse a preference write.
 */
final class Phone
{
    public const COUNTRY_CODE = '374';

    /** Always returns a string; "" for input with no digits at all. */
    public static function normalize(?string $phone): string
    {
        $digits = preg_replace('/\D+/u', '', (string) $phone) ?? '';

        if (str_starts_with($digits, '0') && strlen($digits) === 9) {
            return self::COUNTRY_CODE.substr($digits, 1);
        }

        return $digits;
    }

    /**
     * Storage key for `phone_digits` columns: null when there is nothing to match
     * on, so an empty phone never indexes as "" and collides with other empties.
     */
    public static function key(?string $phone): ?string
    {
        $normalized = self::normalize($phone);

        return $normalized !== '' ? $normalized : null;
    }

    public static function same(?string $a, ?string $b): bool
    {
        $na = self::normalize($a);
        $nb = self::normalize($b);

        return $na !== '' && $nb !== '' && $na === $nb;
    }
}
