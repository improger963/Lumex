<?php

namespace App\Policies;

use App\Models\InventoryCount;
use App\Models\User;

/**
 * Physical inventory counts (V4 §13 / §24). One ability per explicit transition
 * (CreateInventoryCount, RecordCountLines, SubmitInventoryCount,
 * ApproveInventoryCount, CancelInventoryCount), all gated by the reused
 * `inventory` permission. Approval is what writes variance movements; the policy
 * intentionally does not add a separate count-approval privilege because the
 * spec reuses existing V2 grants (§24 "extend only where necessary").
 */
final class InventoryCountPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, InventoryCount $count): bool
    {
        return $actor->canPermission('inventory');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Counters may record/re-record lines while the session is open. */
    public function record(User $actor, InventoryCount $count): bool
    {
        return $actor->canPermission('inventory');
    }

    public function submit(User $actor, InventoryCount $count): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Writes adjustment movements for variances (§13). */
    public function approve(User $actor, InventoryCount $count): bool
    {
        return $actor->canPermission('inventory');
    }

    public function cancel(User $actor, InventoryCount $count): bool
    {
        return $actor->canPermission('inventory');
    }
}
