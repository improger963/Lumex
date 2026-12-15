<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Sequential document reference numbers (Backend V4 §12 / §13 / §16 / §17 / §18).
 *
 * Numbers are DERIVED from the documents table — never supplied by the client
 * and never invented. Format: PREFIX-PERIOD-#### (TR-20261216-0001,
 * PO-202612-0007). Call inside the write transaction; the unique column plus
 * the existence re-check makes concurrent issuance safe end to end.
 */
final class DocumentNumbers
{
    public static function next(string $prefix, string $table, string $column = 'reference_number', string $periodFormat = 'Ymd'): string
    {
        $stem = $prefix.'-'.now()->format($periodFormat).'-';

        do {
            $last = DB::table($table)->where($column, 'like', $stem.'%')->max($column);
            $seq = $last === null ? 1 : (int) substr((string) $last, strlen($stem)) + 1;
            $candidate = $stem.str_pad((string) $seq, 4, '0', STR_PAD_LEFT);
        } while (DB::table($table)->where($column, $candidate)->exists());

        return $candidate;
    }
}
