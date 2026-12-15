<?php

namespace App\Policies;

use App\Models\InventoryReservation;
use App\Models\User;

/**
 * Reservation oversight (V4 §11 / §24). Holds are normally created and settled
 * by the order side and expire automatically via the scheduled job; admins may
 * list them, place manual holds, and settle them early (release/consume) — all
 * under the reused `inventory` permission. There is no edit surface: a
 * reservation's quantity is fixed at creation, corrections settle and re-hold.
 */
final class InventoryReservationPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    public function view(User $actor, InventoryReservation $reservation): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Manual hold via POST /admin/inventory/reservations (ReserveStock). */
    public function create(User $actor): bool
    {
        return $actor->canPermission('inventory');
    }

    /** Early settlement (released|consumed) via SettleReservation. */
    public function settle(User $actor, InventoryReservation $reservation): bool
    {
        return $actor->canPermission('inventory');
    }
}
