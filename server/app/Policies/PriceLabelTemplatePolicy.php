<?php

namespace App\Policies;

use App\Models\PriceLabelTemplate;
use App\Models\User;

/**
 * Physical price-label templates (Visual Price Label Designer §12).
 *
 * Two capability tiers, mirroring the spec's permission separation:
 *   • `priceLabels`  — product staff can open the designer, list templates and
 *     generate/print labels (the read side of the template gallery).
 *   • `priceLabels.manage` — admin only; rewriting a template changes every
 *     future sticker, so create/update/delete/duplicate/set-default are gated
 *     behind the distinct grant that is absent from managerDefaults().
 *
 * There is deliberately no implicit super-admin bypass (identity §07): admin
 * passes because the seeder grants every capability in Permission::all().
 */
final class PriceLabelTemplatePolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('priceLabels') || $actor->canPermission('priceLabels.manage');
    }

    public function view(User $actor, PriceLabelTemplate $template): bool
    {
        return $actor->canPermission('priceLabels') || $actor->canPermission('priceLabels.manage');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('priceLabels.manage');
    }

    public function update(User $actor, PriceLabelTemplate $template): bool
    {
        return $actor->canPermission('priceLabels.manage');
    }

    public function delete(User $actor, PriceLabelTemplate $template): bool
    {
        return $actor->canPermission('priceLabels.manage');
    }

    public function duplicate(User $actor, PriceLabelTemplate $template): bool
    {
        return $actor->canPermission('priceLabels.manage');
    }

    public function setDefault(User $actor, PriceLabelTemplate $template): bool
    {
        return $actor->canPermission('priceLabels.manage');
    }
}
