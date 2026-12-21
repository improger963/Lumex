<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Support\RbacResolver;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create / update / attach permissions to a role (identity §07).
 *
 * System roles (customer/manager/admin) can receive permission adjustments
 * but not deletion. Assigning a permission the caller does not hold is
 * refused (least-privilege propagation).
 */
final class UpsertRole
{
    public function __construct(
        private readonly Request $request,
        private readonly RbacResolver $rbac,
    ) {}

    /**
     * @param  array{name?: string, label?: string, description?: string|null, is_active?: bool, permissions?: list<string>}  $input
     */
    public function handle(User $actor, ?Role $role, array $input): Role
    {
        return DB::transaction(function () use ($actor, $role, $input): Role {
            if ($role === null) {
                $role = Role::query()->create([
                    'name' => (string) ($input['name'] ?? ''),
                    'label' => (string) ($input['label'] ?? $input['name'] ?? ''),
                    'description' => $input['description'] ?? null,
                    'is_system' => false,
                    'is_active' => (bool) ($input['is_active'] ?? true),
                ]);
                event($this->audit(AuditEvent::RoleCreated, $actor, $role));

                // The grant list belongs to the role from the moment it is
                // created: dropping it here made a create call answer 201 with
                // a role that carries NO permission — a false success that
                // silently produced an account with no capabilities.
                $this->applyPermissions($actor, $role, $input);

                return $role->refresh();
            }

            $role->forceFill(array_filter([
                'label' => $input['label'] ?? null,
                'description' => $input['description'] ?? null,
                'is_active' => array_key_exists('is_active', $input) ? (bool) $input['is_active'] : null,
            ], fn ($v) => $v !== null))->save();

            $this->applyPermissions($actor, $role, $input);

            event($this->audit(AuditEvent::RoleUpdated, $actor, $role));

            return $role->refresh();
        });
    }

    /**
     * Attach the requested permissions to the role (no-op when the payload
     * carries none). Shared by create and update so both paths behave the
     * same way.
     *
     * @param  array{name?: string, label?: string, description?: string|null, is_active?: bool, permissions?: list<string>}  $input
     */
    private function applyPermissions(User $actor, Role $role, array $input): void
    {
        if (! array_key_exists('permissions', $input) || ! is_array($input['permissions'])) {
            return;
        }

        /** @var list<string> $names */
        $names = $input['permissions'];
        $this->assertGrantable($actor, $names);

        $ids = Permission::query()->whereIn('name', $names)->pluck('id')->all();
        if (count($ids) !== count($names)) {
            throw new ApiException(422, 'UNKNOWN_PERMISSION', __('auth.unknown_permission'));
        }
        $role->permissions()->sync($ids);

        // Invalidate cached permissions of every user holding this role.
        $affected = $role->users()->pluck('users.id')->all();
        $this->rbac->forget($affected);

        event($this->audit(AuditEvent::PermissionChanged, $actor, $role, ['count' => count($ids)]));
    }

    /**
     * @param  list<string>  $names
     */
    private function assertGrantable(User $actor, array $names): void
    {
        $held = $actor->permissions();
        // Only an actor with `roles` may edit role permissions at all; the
        // controller-level Gate already enforced that. Here we refuse to
        // elevate a role above the actor's own permission set (identity §07).
        foreach ($names as $n) {
            if (! in_array($n, $held, true)) {
                throw new ApiException(403, 'FORBIDDEN', __('auth.forbidden'));
            }
        }
    }

    /**
     * @param  array<string, mixed>  $metadata
     */
    private function audit(AuditEvent $event, User $actor, Role $role, array $metadata = []): IdentityEvent
    {
        return new IdentityEvent(
            event: $event,
            actor: $actor,
            target: null,
            requestId: (string) $this->request->attributes->get('lumex_request_id'),
            ipAddress: $this->request->ip(),
            userAgent: $this->request->userAgent(),
            metadata: ['role' => $role->name, ...$metadata],
        );
    }
}
