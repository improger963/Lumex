<?php

namespace App\Policies;

use App\Models\ReturnRequest;
use App\Models\User;

/**
 * Customer return request access (Backend V7 §32-§43). Two audiences:
 *
 *   • A CUSTOMER sees and creates return requests ONLY on their own linked
 *     order (user_id match), and may cancel before receipt.
 *   • STAFF work the RMA lifecycle (authorize, receipt, inspection,
 *     dispositions, completion) behind the `returns` grant — the same grant
 *     that already covers supplier returns, kept distinct from the money
 *     gate `returns.refund` (§40).
 *
 * Deny-by-default: an unauthenticated principal gets nothing.
 */
final class ReturnRequestPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('returns');
    }

    public function view(User $actor, ReturnRequest $return): bool
    {
        return $return->user_id === $actor->id || $actor->canPermission('returns');
    }

    /** RMA authorization / rejection is staff work (§35). */
    public function authorize(User $actor, ReturnRequest $return): bool
    {
        return $actor->canPermission('returns');
    }

    /** Physical receipt, inspection and dispositions are warehouse work (§36). */
    public function receive(User $actor, ReturnRequest $return): bool
    {
        return $actor->canPermission('returns');
    }

    public function inspect(User $actor, ReturnRequest $return): bool
    {
        return $actor->canPermission('returns');
    }

    public function decide(User $actor, ReturnRequest $return): bool
    {
        return $actor->canPermission('returns');
    }

    /** Closing the RMA lifecycle is staff work (§32). */
    public function complete(User $actor, ReturnRequest $return): bool
    {
        return $actor->canPermission('returns');
    }

    /** A customer may cancel only their own request, before receipt (§35). */
    public function cancel(User $actor, ReturnRequest $return): bool
    {
        if ($return->user_id === $actor->id) {
            return ! in_array($return->status, ['received', 'under_inspection', 'completed'], true);
        }

        return $actor->canPermission('returns');
    }
}
