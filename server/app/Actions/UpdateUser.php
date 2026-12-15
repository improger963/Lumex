<?php

namespace App\Actions;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\Role;
use App\Models\User;
use App\Services\AuthSessionRecorder;
use App\Support\RbacResolver;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Admin-driven user update: role assignment, status change (suspend,
 * reactivate, archive), profile fields and internal notes.
 *
 * Every sensitive branch revokes the target's sessions and drops the RBAC
 * cache so the change takes effect on the very next request (identity §06).
 * The final active admin cannot be demoted, suspended or archived — the
 * server refuses with LAST_ADMIN_PROTECTED rather than rely on the UI.
 */
final class UpdateUser
{
    public function __construct(
        private readonly Request $request,
        private readonly RbacResolver $rbac,
        private readonly AuthSessionRecorder $recorder,
    ) {}

    /**
     * @param  array{role?: string|null, roles?: list<string>|null, status?: string|null, blocked?: bool|null, name?: string|null, email?: string|null, phone?: string|null, adminNote?: string|null, admin_note?: string|null}  $input
     */
    public function handle(User $actor, User $target, array $input): User
    {
        return DB::transaction(function () use ($actor, $target, $input): User {
            $rolesDirty = false;

            if (array_key_exists('role', $input) && is_string($input['role']) && $input['role'] !== '') {
                $rolesDirty = $this->applySingleRole($actor, $target, $input['role']) || $rolesDirty;
            } elseif (array_key_exists('roles', $input) && is_array($input['roles'])) {
                /** @var list<string> $list */
                $list = $input['roles'];
                $rolesDirty = $this->applyRoleList($actor, $target, $list) || $rolesDirty;
            }

            $statusDirty = false;
            if (array_key_exists('status', $input) && is_string($input['status'])) {
                $new = AccountStatus::tryFrom($input['status']);
                if ($new === null) {
                    throw new ApiException(422, 'INVALID_STATUS', __('auth.invalid_status'));
                }
                if ($new !== $target->status) {
                    $this->guardAgainstLastAdmin($target, $new);
                    $target->forceFill([
                        'status' => $new,
                        'blocked_at' => $new === AccountStatus::Active ? null : Carbon::now(),
                    ])->save();
                    $statusDirty = true;
                }
            } elseif (array_key_exists('blocked', $input)) {
                $blocked = (bool) $input['blocked'];
                $new = $blocked ? AccountStatus::Suspended : AccountStatus::Active;
                if ($new !== $target->status) {
                    $this->guardAgainstLastAdmin($target, $new);
                    $target->forceFill([
                        'status' => $new,
                        'blocked_at' => $blocked ? Carbon::now() : null,
                    ])->save();
                    $statusDirty = true;
                }
            }

            $profile = [];
            foreach (['name', 'email', 'phone'] as $field) {
                if (array_key_exists($field, $input) && $input[$field] !== null) {
                    $profile[$field] = $field === 'email'
                        ? mb_strtolower(trim((string) $input[$field]))
                        : (string) $input[$field];
                }
            }
            $note = $input['adminNote'] ?? $input['admin_note'] ?? null;
            if (array_key_exists('adminNote', $input) || array_key_exists('admin_note', $input)) {
                $target->forceFill(['admin_note' => is_string($note) && $note !== '' ? $note : null])->save();
            }
            if ($profile !== []) {
                if (isset($profile['email']) && User::withTrashed()->where('email', $profile['email'])->whereKeyNot($target->id)->exists()) {
                    throw new ApiException(409, 'EMAIL_TAKEN', __('auth.email_taken'));
                }
                $target->forceFill($profile)->save();
            }

            if ($rolesDirty || $statusDirty) {
                $this->rbac->forget([$target->id]);
                $this->recorder->revokeForUser($target, keepCurrent: false);
            }

            $this->audit($actor, $target, $rolesDirty, $statusDirty);

            return $target->refresh();
        });
    }

    private function applySingleRole(User $actor, User $target, string $roleName): bool
    {
        return $this->applyRoleList($actor, $target, [$roleName]);
    }

    /**
     * @param  list<string>  $roleNames
     */
    private function applyRoleList(User $actor, User $target, array $roleNames): bool
    {
        $roles = Role::query()->whereIn('name', $roleNames)->get();
        if ($roles->count() !== count($roleNames)) {
            throw new ApiException(422, 'UNKNOWN_ROLE', __('auth.unknown_role'));
        }

        // Granting `admin` requires `roles` permission (identity §07).
        if ($roles->contains(fn (Role $r) => $r->name === 'admin') && ! $actor->canPermission('roles')) {
            throw new ApiException(403, 'FORBIDDEN', __('auth.forbidden'));
        }

        // Never strip the last admin's role.
        if ($target->roleNames() === ['admin'] && ! $roles->contains(fn (Role $r) => $r->name === 'admin')) {
            $this->guardAgainstLastAdmin($target, AccountStatus::Active);
        }

        $target->roles()->syncWithoutDetaching($roles->modelKeys());
        $current = $target->roles()->pluck('roles.id')->all();
        $detach = array_diff($current, $roles->modelKeys());
        if ($detach !== []) {
            $target->roles()->detach($detach);
        }

        return true;
    }

    private function guardAgainstLastAdmin(User $target, AccountStatus $new): void
    {
        if ($new === AccountStatus::Active) {
            return;
        }
        if (! in_array('admin', $target->roleNames(), true)) {
            return;
        }

        $adminsStillActive = User::query()
            ->active()
            ->whereKeyNot($target->id)
            ->whereHas('roles', fn ($q) => $q->where('roles.name', 'admin'))
            ->exists();

        if (! $adminsStillActive) {
            throw new ApiException(409, 'LAST_ADMIN_PROTECTED', __('auth.last_admin_protected'));
        }
    }

    private function audit(User $actor, User $target, bool $rolesDirty, bool $statusDirty): void
    {
        $meta = ['roles' => $rolesDirty, 'status' => $statusDirty];
        $event = match (true) {
            $rolesDirty => AuditEvent::RoleAssigned,
            $statusDirty && $target->status === AccountStatus::Active => AuditEvent::AccountReactivated,
            $statusDirty && $target->status === AccountStatus::Suspended => AuditEvent::AccountSuspended,
            $statusDirty => AuditEvent::AccountArchived,
            default => AuditEvent::ProfileUpdated,
        };

        event(new IdentityEvent(
            event: $event,
            actor: $actor,
            target: $target,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: $meta,
        ));
    }
}
