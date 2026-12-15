<?php

namespace App\Actions;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Creates a staff account (manager or admin) via `POST /admin/users`.
 *
 * Public registration must NEVER call this Action. The controller has
 * already verified the caller's `users` permission via UserPolicy; this
 * Action still refuses to attach `admin` unless the caller also holds it
 * (identity §07: prevent privilege escalation beyond one's own scope).
 */
final class CreateStaffUser
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @param  array{name: string, email: string, phone?: string|null, password: string, role: string, adminNote?: string|null}  $input
     */
    public function handle(User $actor, array $input): User
    {
        $roleName = (string) $input['role'];
        $email = mb_strtolower(trim($input['email']));

        if ($roleName === 'admin' && ! $actor->canPermission('users')) {
            throw new ApiException(403, 'FORBIDDEN', __('auth.forbidden'));
        }

        return DB::transaction(function () use ($actor, $input, $roleName, $email): User {
            if (User::withTrashed()->where('email', $email)->exists()) {
                throw new ApiException(409, 'EMAIL_TAKEN', __('auth.email_taken'));
            }

            $role = Role::query()->where('name', $roleName)->first();
            if ($role === null) {
                throw new ApiException(422, 'UNKNOWN_ROLE', __('auth.unknown_role'));
            }

            $user = User::query()->create([
                'name' => trim($input['name']),
                'email' => $email,
                'phone' => $input['phone'] ?? null,
                'password' => $input['password'],
                'locale' => (string) ($input['locale'] ?? $this->request->getLocale()),
                'status' => AccountStatus::Active,
                'admin_note' => $input['adminNote'] ?? null,
                'password_changed_at' => Carbon::now(),
                // Force the imported / created account through password reset
                // on first login (identity §05: no demo hashes as credentials).
                'must_change_password' => true,
            ]);

            $user->roles()->attach($role->id, [
                'granted_at' => Carbon::now(),
                'granted_by' => $actor->id,
            ]);

            event(new IdentityEvent(
                event: AuditEvent::StaffCreated,
                actor: $actor,
                target: $user,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['email' => $email, 'role' => $roleName],
            ));

            return $user->refresh();
        });
    }
}
