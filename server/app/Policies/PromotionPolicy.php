<?php

namespace App\Policies;

use App\Models\Promotion;
use App\Models\User;

/**
 * Promotion + daily-offer administration (Backend V5 §12–§20 / §29 / §32).
 *
 * Campaign edits, lifecycle transitions and deletion all require the `discounts`
 * capability (a manager grant). Daily offers are configured through the same
 * unified engine but surface on the merchandising screen, so their authoring is
 * ALSO satisfied by `content.merchandising` (§20) — either grant unlocks a
 * flagged row; neither changes how the engine prices it.
 */
final class PromotionPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('discounts') || $actor->canPermission('content.merchandising');
    }

    public function view(User $actor, Promotion $promotion): bool
    {
        return $this->viewAny($actor);
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('discounts') || $actor->canPermission('content.merchandising');
    }

    public function update(User $actor, Promotion $promotion): bool
    {
        return $promotion->is_daily_offer ? $this->create($actor) : $actor->canPermission('discounts');
    }

    public function transition(User $actor, Promotion $promotion): bool
    {
        return $this->update($actor, $promotion);
    }

    public function delete(User $actor, Promotion $promotion): bool
    {
        return $actor->canPermission('discounts');
    }
}
