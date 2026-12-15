<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\Permission as PermissionEnum;
use App\Http\Controllers\Controller;
use App\Http\Resources\PermissionResource;
use App\Models\Permission;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Read-only view of the capability catalog (identity §08).
 *
 * Permissions are defined in code and mirrored into the `permissions` table
 * by RolesAndPermissionsSeeder. The admin UI lists them here to build custom
 * roles; nothing about the set itself is user-editable at runtime.
 *
 * GET /admin/permissions
 */
final class PermissionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        // Every staff member with `users` or `roles` may view the catalog.
        $this->authorize('viewAny', Permission::class);

        $rows = Permission::query()->orderBy('domain')->orderBy('name')->get();

        return response()->json([
            'items' => $rows
                ->map(fn (Permission $p) => PermissionResource::make($p)->resolve($request))
                ->all(),
            'grouped' => PermissionEnum::groupedByDomain(),
        ]);
    }
}
