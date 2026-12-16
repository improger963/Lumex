<?php

namespace App\Policies;

use App\Models\CustomerAddress;
use App\Models\User;

/**
 * Saved address book access (Backend V6 §10/§36). Strictly owner-scoped: an
 * address is readable/writable only by the authenticated customer it belongs to.
 * There is deliberately no staff branch — the address book is a customer surface,
 * and checkout re-checks ownership again inside CheckoutEngine before ever
 * snapshotting a chosen address (§10). Deny-by-default otherwise.
 */
final class CustomerAddressPolicy
{
    public function viewAny(User $actor): bool
    {
        return true;
    }

    public function view(User $actor, CustomerAddress $address): bool
    {
        return $address->user_id === $actor->id;
    }

    public function create(User $actor): bool
    {
        return true;
    }

    public function update(User $actor, CustomerAddress $address): bool
    {
        return $address->user_id === $actor->id;
    }

    public function delete(User $actor, CustomerAddress $address): bool
    {
        return $address->user_id === $actor->id;
    }
}
