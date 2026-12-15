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

    public function handle(User $user, bool $includeCurrent = false): int
    {
        $count = $this->recorder->revokeForUser($user, keepCurrent: ! $includeCurrent);

        if ($includeCurrent) {
            Auth::guard('web')->logout();
        }

        event(new IdentityEvent(
            event: AuditEvent::LogoutAll,
            actor: $user,
            target: $user,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['revoked' => $count, 'include_current' => $includeCurrent],
        ));

        return $count;
    }
}
