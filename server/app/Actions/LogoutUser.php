<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Session;

/**
 * End the current session (identity §04).
 */
final class LogoutUser
{
    public function __construct(
        private readonly Request $request,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    public function handle(?User $user): void
    {
        $actor = $user ?? Auth::user();

        $this->recorder->destroyCurrent();
        Auth::guard('web')->logout();

        if ($actor instanceof User) {
            event(new IdentityEvent(
                event: AuditEvent::Logout,
                actor: $actor,
                target: $actor,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['session_id' => Session::getId()],
            ));
        }
    }
}
