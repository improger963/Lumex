<?php

namespace App\Http\Resources\Concerns;

use App\Models\User;
use Illuminate\Http\Request;

/**
 * Shared boundary helpers for inventory/procurement Resources (V4 §21 / §24).
 *
 * Balances are stored as fixed-precision decimal strings; the admin UI models
 * quantities as display numbers, so we render floats here (conversion only —
 * all exact maths stays in App\Support\Qty inside the Actions). Cost figures are
 * confidential: they surface ONLY for a products.costPrice holder, never for a
 * generic `inventory` grant, and never on a public projection.
 */
trait FormatsInventory
{
    /** Exact decimal string → display float (null-safe). */
    protected function qty(mixed $decimal): ?float
    {
        return $decimal === null ? null : (float) $decimal;
    }

    /** Whether the request actor may see cost/valuation figures (§24). */
    protected function maySeeCost(Request $request): bool
    {
        $user = $request->user();

        return $user instanceof User && $user->canPermission('products.costPrice');
    }
}
