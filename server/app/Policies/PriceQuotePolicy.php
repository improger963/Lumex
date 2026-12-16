<?php

namespace App\Policies;

use App\Models\PriceQuote;
use App\Models\User;

/**
 * Price-quote snapshot access (Backend V5 §22 / §24 / §26).
 *
 * A quote is confidential commercial output. An authenticated shopper may fetch
 * only their own quotes (matched on user_id); staff (admin/manager) may read any
 * for preview/reconciliation. Creation is not gated here — quote requests are
 * authorised at the public rate-limited endpoint, and the snapshot is written
 * by the engine, never by the caller (§24 immutability).
 */
final class PriceQuotePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->isStaff();
    }

    public function view(User $actor, PriceQuote $quote): bool
    {
        return $actor->isStaff()
            || ($quote->user_id !== null && $quote->user_id === $actor->id);
    }
}
