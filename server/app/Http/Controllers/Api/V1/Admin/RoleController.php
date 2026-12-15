<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\UpsertRole;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpsertRoleRequest;
use App\Http\Resources\RoleResource;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Role administration (identity §07, §08).
 *
 * GET    /admin/roles         list system + custom roles with permissions
 * POST   /admin/roles         create a custom role
 * PATCH  /admin/roles/{id}    rename / toggle active / adjust permissions
 * DELETE /admin/roles/{id}    remove a custom role (system roles protected)
 */
final class RoleController extends Controller
{
    public function __construct(private readonly UpsertRole $upsert) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Role::class);

        $roles = Role::query()->with('permissions')->orderBy('is_system')->orderBy('name')->get();

        return response()->json([
            'items' => $roles
                ->map(fn (Role $r) => RoleResource::make($r)->resolve($request))
                ->all(),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $role = Role::query()->with('permissions')->findOrFail($id);
        $this->authorize('view', $role);

        return response()->json(RoleResource::make($role)->resolve($request));
    }

    public function store(UpsertRoleRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Role::class);

        $role = $this->upsert->handle($actor, null, $request->validated());
        $role->load('permissions');

        return response()->json(RoleResource::make($role)->resolve($request), 201);
    }

    public function update(UpsertRoleRequest $request, int $id): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $role = Role::query()->findOrFail($id);
        $this->authorize('update', $role);

        $updated = $this->upsert->handle($actor, $role, $request->validated());
        $updated->load('permissions');

        return response()->json(RoleResource::make($updated)->resolve($request));
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $role = Role::query()->findOrFail($id);
        $this->authorize('delete', $role);

        if ($role->is_system) {
            throw new ApiException(409, 'FORBIDDEN', __('auth.forbidden'));
        }

        $role->delete();

        return response()->json(null, 204);
    }
}
