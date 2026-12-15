<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;

/**
 * Revokes one specific session of a user (their own device list, or an
 * admin-driven "sign this user out" action).
 */
final class RevokeSession
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(User $user, string $sessionId): bool
    {
        $ok = $this->recorder->revokeOne($user, $sessionId);

        if ($ok) {
            event(new IdentityEvent(
                event: AuditEvent::SessionRevoked,
                actor: $this->request->user() instanceof User ? $this->request->user() : $user,
                target: $user,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['session_id' => $sessionId],
            ));
        }

        return $ok;
    }
}
