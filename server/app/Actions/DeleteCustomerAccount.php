<?php

namespace App\Actions;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\Cart;
use App\Models\CustomerAddress;
use App\Models\NotificationPreference;
use App\Models\User;
use App\Models\WishlistItem;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Throwable;

/**
 * Self-service account deletion (identity §11).
 *
 * `users` is soft-deleting, and that is exactly what the ledger needs: `orders.user_id`,
 * `customer_receivables.customer_id` and every staff attribution keep pointing at a real
 * person, so a closed account never rewrites history (§6 — historical orders and
 * accounting records survive). What DOES go is the customer's own working data, the
 * rows that exist only to serve a live session:
 *
 *   wishlist (opaque `user:{id}` owner_key, no FK to cascade it), saved carts and their
 *   lines, address book, per-channel notification preferences.
 *
 * Because the identity row stays, the unique email stays reserved — which is what
 * RegisterCustomer and CreateStaffUser already assume by checking `withTrashed()`. A
 * deleted customer who returns must be restored by staff, not re-registered.
 *
 * The child rows are removed with query-builder deletes rather than model deletes on
 * purpose: `customer_addresses` is soft-deleting so a single archived address survives
 * an operator's edit, but an account closure is meant to leave nothing behind.
 *
 * Admin-driven removal stays separately disabled (UserPolicy::delete); this endpoint only
 * ever acts on `$request->user()`.
 */
final class DeleteCustomerAccount
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(User $user, string $password): void
    {
        if (! Hash::check($password, $user->password)) {
            throw new ApiException(400, 'WRONG_PASSWORD', __('auth.wrong_password'));
        }

        $this->guardLastAdmin($user);

        DB::transaction(function () use ($user): void {
            WishlistItem::query()->where('owner_key', 'user:'.$user->id)->delete();

            // A cart is deleted, not closed: its lines follow through the DB cascade.
            Cart::query()->where('user_id', $user->id)->delete();

            CustomerAddress::query()->where('user_id', $user->id)->delete();
            NotificationPreference::query()->where('user_id', $user->id)->delete();

            $user->delete();
        });

        event(new IdentityEvent(
            event: AuditEvent::AccountDeleted,
            actor: $user,
            target: $user,
            // Nothing else is recorded: the erased rows are gone, and copying their
            // contents into the audit log would re-create the data just deleted.
            metadata: ['purged' => ['wishlist', 'carts', 'addresses', 'preferences']],
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
        ));

        // Outside the transaction on purpose: the sweep must run even if the caller's
        // own cookie teardown trips, and a live session for a withdrawn account is the
        // one outcome that must not survive.
        try {
            $this->recorder->revokeForUser($user, keepCurrent: false);
        } catch (Throwable) {
            // Defence in depth, not the guarantee — auth:sanctum and the `active`
            // middleware both resolve the user, and a soft-deleted one no longer does.
        }
    }

    /**
     * The same rule UpdateUser enforces before demoting or blocking the last admin: the
     * shop must never be left with nobody who can sign in and administer it.
     */
    private function guardLastAdmin(User $user): void
    {
        if (! in_array('admin', $user->roleNames(), true) || $user->status !== AccountStatus::Active) {
            return;
        }

        $another = User::query()
            ->active()
            ->whereKeyNot($user->id)
            ->whereHas('roles', fn ($q) => $q->where('roles.name', 'admin'))
            ->exists();

        if (! $another) {
            throw new ApiException(409, 'LAST_ADMIN', __('auth.last_admin_protected'));
        }
    }
}
