<?php

namespace App\Services\Pricing;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Transaction wrapper for the commercial write paths (Backend V5 §19 / §33).
 *
 * Same bounded deadlock/lock-timeout retry policy the inventory engine uses:
 * MySQL row locks are the only truth for limited-use coupons, so a transient
 * lock conflict must be retried rather than surfaced — while anything else
 * propagates unchanged. Reservation/consumption actions run their whole
 * read-validate-write sequence inside run() with explicit lockForUpdate()
 * reads; previews never touch it (§19 "preview must not consume").
 */
final class PricingTransaction
{
    private const MAX_ATTEMPTS = 4;

    /**
     * @template T
     *
     * @param  callable():T  $work
     * @return T
     */
    public function run(callable $work): mixed
    {
        $attempt = 0;

        while (true) {
            try {
                return DB::transaction($work);
            } catch (QueryException $e) {
                if (! $this->isLockConflict($e) || ++$attempt >= self::MAX_ATTEMPTS) {
                    throw $e;
                }
                usleep(40_000 * $attempt);
            }
        }
    }

    /** Unique-key violations surface as a typed conflict to callers. */
    public function isDuplicateKey(QueryException $e): bool
    {
        return (bool) preg_match('/(1062|UNIQUE constraint failed|duplicate)/i', $e->getMessage());
    }

    private function isLockConflict(QueryException $e): bool
    {
        return (bool) preg_match('/(1213|1205|deadlock|lock wait timeout)/i', $e->getMessage());
    }
}
