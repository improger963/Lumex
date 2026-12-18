<?php

namespace App\Services\Communication;

/**
 * Plain-text hygiene for everything a human types into the platform (V9 §3).
 *
 * Port of sanitizePlainText() in client/src/lib/notifications.ts and used for chat
 * messages, visitor profiles and internal notes. Two rules matter:
 *
 *  1. Control characters go, but TAB, LF and CR stay — a support message may be a
 *     pasted list. Anything else in C0/C1 is invisible noise that a transcript
 *     should not have to defend against.
 *  2. NOTHING here escapes or parses HTML. Chat text is stored as typed and is
 *     rendered by React, which escapes it; double-escaping on the server would
 *     show `&amp;` to the reader, and emitting HTML would be a stored-XSS surface.
 *
 * Truncation is by Unicode code point, not byte, so a 2000-character Armenian
 * message is not cut in half the way `substr()` would.
 */
final class PlainText
{
    /** C0/C1 controls except \t (09), \n (0A), \r (0D), plus DEL. */
    private const CONTROLS = '/[\x{00}-\x{08}\x{0B}\x{0C}\x{0E}-\x{1F}\x{7F}]/u';

    /** Matches JavaScript's String.prototype.trim(): whitespace + NBSP edges. */
    private const EDGES = '/^[\s\x{00A0}]+|[\s\x{00A0}]+$/u';

    public static function sanitize(?string $input, int $maxLen = 2000): string
    {
        $cleaned = preg_replace(self::CONTROLS, '', (string) $input) ?? '';
        $trimmed = preg_replace(self::EDGES, '', $cleaned) ?? '';

        return mb_substr($trimmed, 0, $maxLen);
    }

    /**
     * Inbox preview: the first line, flattened and shortened. The list view shows
     * this in a single-line cell, so a pasted multi-line message must not become a
     * wall of text (and the column is capped at 200 characters in the schema).
     */
    public static function preview(?string $text, int $length = 120): string
    {
        $flat = preg_replace('/\s+/u', ' ', (string) $text) ?? '';

        return mb_substr(trim($flat), 0, $length);
    }
}
