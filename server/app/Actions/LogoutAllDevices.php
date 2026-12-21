<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Revokes every active session of the user, keeping the current one (used
 * by the "Sign out from other devices" button and by admin-driven
 * `POST /admin/users/{id}/revoke-sessions`).
 */
final class LogoutAllDevices
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    /**
     * @param  User  $user  the account whose sessions are revoked
     * @param  bool  $includeCurrent  also drop that account's own current session
     * @param  User|null  $actor  who performed the revocation (an administrator
     *                            revoking somebody else's sessions); defaults to
     *                            the account itself for self-service.
     */
    public function handle(User $user, bool $includeCurrent = false, ?User $actor = null): int
    {
        $count = $this->recorder->revokeForUser($user, keepCurrent: ! $includeCurrent);

        // Only the account's OWN current session can be ended here. When an
        // administrator revokes somebody else's sessions the recorder has
        // already destroyed them, and calling logout() would sign the
        // ADMINISTRATOR out instead of the target (the guard acts on the
        // authenticated caller, not on $user).
        if ($includeCurrent && $this->request->user()?->is($user)) {
            Auth::guard('web')->logout();
        }

        event(new IdentityEvent(
            event: AuditEvent::LogoutAll,
            actor: $actor ?? $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['revoked' => $count, 'include_current' => $includeCurrent],
        ));

        return $count;
    }
}
